import os
import hashlib
import logging
import shutil
from datetime import datetime
from io import BytesIO
import zipfile
from flask import Flask, jsonify, request, send_file
from werkzeug.utils import secure_filename
from PIL import Image
from flask_jwt_extended import JWTManager, jwt_required, get_jwt_identity
from pymongo.errors import ServerSelectionTimeoutError
from flask_cors import CORS
from dotenv import load_dotenv

from dhash_analysis import run_dhash_analysis
from eye_analysis import analyze_eyes
from quality_analysis import analyze_quality

load_dotenv()

USE_IN_MEMORY_DB = os.environ.get("USE_IN_MEMORY_DB") == "1"

if USE_IN_MEMORY_DB:
    from mongomock import MongoClient  # type: ignore
else:
    from pymongo import MongoClient



app = Flask(__name__)
cors_origins = os.environ.get("CORS_ORIGINS", "*")
CORS(app, resources={r"/*": {"origins": cors_origins.split(",")}}, supports_credentials=True)
app.config["UPLOAD_ROOT"] = os.path.join(os.path.dirname(__file__), "public/media")
app.config["JWT_SECRET_KEY"] = "super-secret-key"  # має збігатися з auth/app.py

jwt = JWTManager(app)
@jwt.unauthorized_loader
def unauthorized_callback(callback):
    return jsonify({"error": "Missing or invalid token"}), 401

@jwt.invalid_token_loader
def invalid_token_callback(error):
    return jsonify({"error": "Invalid or corrupted token"}), 401

@jwt.expired_token_loader
def expired_token_callback(jwt_header, jwt_payload):
    return jsonify({"error": "Token has expired. Please log in again."}), 401

# === MongoDB connection ===
mongo_uri = os.environ.get("MONGO_URI")
if USE_IN_MEMORY_DB:
    client = MongoClient()
else:
    client = MongoClient(mongo_uri or "mongodb://admin:admin123@mongo:27017/?authSource=admin")
db = client["photo_analyzer"]

def _get_max_file_size_bytes():
    try:
        max_megabytes = float(os.environ.get("MAX_FILE_SIZE_MB", "5"))
    except ValueError:
        max_megabytes = 5
    max_megabytes = max(0.1, max_megabytes)
    return int(max_megabytes * 1024 * 1024)


app.config["MAX_CONTENT_LENGTH"] = _get_max_file_size_bytes()

# === Конфіг ===
ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp", "heic"}
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
PREVIEW_SIZE = (200, 200)

# dHash config
DEFAULT_DHASH_MAX_DISTANCE = 10   # чим більше — тим менш строго
DEFAULT_DHASH_MAX_IMAGES = 5000
DEFAULT_QUALITY_MAX_IMAGES = DEFAULT_DHASH_MAX_IMAGES


if not USE_IN_MEMORY_DB:
    # === Retry MongoDB ===
    for i in range(10):
        try:
            client.admin.command("ping")
            print("✅ MongoDB is ready")
            break
        except ServerSelectionTimeoutError:
            print("⏳ MongoDB not ready, retrying...")
            import time
            time.sleep(2)

# === Хелпер для хешу ===
def calculate_file_hash(filepath):
    hash_md5 = hashlib.md5()
    with open(filepath, "rb") as f:
        for chunk in iter(lambda: f.read(4096), b""):
            hash_md5.update(chunk)
    return hash_md5.hexdigest()

# === Валідація ===
def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS

def allowed_mime(file):
    return file.mimetype in ALLOWED_MIME_TYPES

def ensure_dirs(username, folder="default"):
    base_root = app.config["UPLOAD_ROOT"]
    pictures_dir = os.path.join(base_root, username, "pictures", folder)
    previews_dir = os.path.join(base_root, username, "previews", folder)
    os.makedirs(pictures_dir, exist_ok=True)
    os.makedirs(previews_dir, exist_ok=True)
    return pictures_dir, previews_dir


def build_photo_id(photo_doc):
    return photo_doc.get("hash") or f"{photo_doc['username']}-{photo_doc['folder']}-{photo_doc['orig_filename']}"


def _safe_remove(path):
    try:
        os.remove(path)
    except FileNotFoundError:
        return
    except Exception:
        logging.warning("Failed to remove file", extra={"path": path})


def _remove_photo_files(username, folder, photo):
    base_root = app.config["UPLOAD_ROOT"]
    picture_path = os.path.join(base_root, username, "pictures", folder, photo["saved_filename"])
    preview_path = os.path.join(base_root, username, "previews", folder, photo["preview_filename"])
    _safe_remove(picture_path)
    _safe_remove(preview_path)


def _remove_photo_from_analysis(username, album_id, removed_photo_id):
    doc = db.dhash_analyses.find_one({"username": username, "album_id": album_id})
    if not doc:
        return

    singles = [pid for pid in doc.get("singles", []) if pid != removed_photo_id]
    new_series = []
    promoted_to_singles = []
    changed = len(singles) != len(doc.get("singles", []))

    for series in doc.get("series", []):
        remaining = [pid for pid in series.get("image_ids", []) if pid != removed_photo_id]
        if len(remaining) == len(series.get("image_ids", [])):
            new_series.append(series)
            continue
        changed = True
        if len(remaining) >= 2:
            new_series.append({"series_id": series.get("series_id"), "image_ids": remaining})
        elif len(remaining) == 1:
            promoted_to_singles.append(remaining[0])

    if not changed:
        return

    singles.extend(promoted_to_singles)

    update_payload = {
        "series": new_series,
        "singles": singles,
    }

    if not new_series and not singles:
        db.dhash_analyses.delete_one({"_id": doc["_id"]})
        return

    db.dhash_analyses.update_one(
        {"_id": doc["_id"]},
        {"$set": update_payload},
    )


def _build_photo_query(username, folder, orig_filename):
    return {"username": username, "folder": folder, "orig_filename": orig_filename}


def _move_photo_files(base_root, username, source_folder, target_folder, photo_doc):
    ensure_dirs(username, target_folder)

    source_picture = os.path.join(
        base_root, username, "pictures", source_folder, photo_doc["saved_filename"]
    )
    source_preview = os.path.join(
        base_root, username, "previews", source_folder, photo_doc["preview_filename"]
    )

    target_picture = os.path.join(
        base_root, username, "pictures", target_folder, photo_doc["saved_filename"]
    )
    target_preview = os.path.join(
        base_root, username, "previews", target_folder, photo_doc["preview_filename"]
    )

    os.makedirs(os.path.dirname(target_picture), exist_ok=True)
    os.makedirs(os.path.dirname(target_preview), exist_ok=True)

    if os.path.exists(source_picture):
        shutil.move(source_picture, target_picture)
    if os.path.exists(source_preview):
        shutil.move(source_preview, target_preview)


# === Роути ===
@app.route("/check", methods=["GET"])
def check():
    return jsonify({"status": "ok", "databases": client.list_database_names()}), 200

@app.route("/upload", methods=["POST"])
@jwt_required()
def upload_photo():
    user = get_jwt_identity()

    if "photo" not in request.files:
        return jsonify({"error": "No file part"}), 400

    file = request.files["photo"]

    if file.filename == "":
        return jsonify({"error": "No selected file"}), 400

    if not allowed_file(file.filename):
        return jsonify({"error": "Invalid file extension"}), 400

    if not allowed_mime(file):
        return jsonify({"error": f"Invalid MIME type: {file.mimetype}"}), 400

    # Конвертація через Pillow для перевірки реального зображення
    try:
        img = Image.open(file.stream)
        img.verify()
        file.stream.seek(0)
        img = Image.open(file.stream).convert("RGB")
    except Exception:
        return jsonify({"error": "Invalid image file"}), 400

    username = user
    folder = request.form.get("folder", "default")
    pictures_dir, previews_dir = ensure_dirs(username, folder)

    filename_raw = secure_filename(file.filename)
    name_wo_ext = os.path.splitext(filename_raw)[0]
    saved_filename = f"{name_wo_ext}.jpg"
    saved_path = os.path.join(pictures_dir, saved_filename)

    # Збереження основного файлу
    img.save(saved_path, "JPEG", quality=90)

    # Прев’юшка
    preview = img.copy()
    preview.thumbnail(PREVIEW_SIZE)
    preview_filename = f"{name_wo_ext}_preview.jpg"
    preview_path = os.path.join(previews_dir, preview_filename)
    preview.save(preview_path, "JPEG", quality=85)

    # Хеш та дублікати
    file_hash = calculate_file_hash(saved_path)
    existing = db.photos.find_one({"hash": file_hash})
    if existing:
        os.remove(saved_path)
        os.remove(preview_path)
        return jsonify({"status": "duplicate", "existing_file": existing["saved_filename"]}), 200

    # Збереження в БД
    doc = {
        "username": username,
        "folder": folder,
        "orig_filename": filename_raw,
        "saved_filename": saved_filename,
        "preview_filename": preview_filename,
        "hash": file_hash,
        "uploaded_at": datetime.utcnow(),
    }
    db.photos.insert_one(doc)

    # ✅ Логування дії користувача
    db.logs.insert_one({
        "action": "upload",
        "email": username,
        "filename": saved_filename,
        "timestamp": datetime.utcnow(),
        "status": "success"
    })

    return jsonify({"status": "uploaded", "filename": saved_filename}), 201

@app.route("/upload_batch", methods=["POST"])
@jwt_required()
def upload_batch():
    user = get_jwt_identity()
    username = user
    folder = request.form.get("folder", "default")
    files = request.files.getlist("files")

    if not files:
        return jsonify({"error": "No files provided"}), 400
    # if len(files) > 20:
    #     return jsonify({"error": "Too many files. Max 20"}), 400

    pictures_dir, previews_dir = ensure_dirs(username, folder)
    results = []

    for file in files:
        filename_raw = secure_filename(file.filename)
        if filename_raw == "" or not allowed_file(filename_raw) or not allowed_mime(file):
            results.append({"file": filename_raw, "status": "skipped", "reason": "invalid_file_or_mime"})
            continue

        try:
            img = Image.open(file.stream)
            img.verify()
            file.stream.seek(0)
            img = Image.open(file.stream).convert("RGB")
        except Exception:
            results.append({"file": filename_raw, "status": "skipped", "reason": "invalid_image"})
            continue

        name_wo_ext = os.path.splitext(filename_raw)[0]
        saved_filename = f"{name_wo_ext}.jpg"
        saved_path = os.path.join(pictures_dir, saved_filename)

        img.save(saved_path, "JPEG", quality=90)

        preview_filename = f"{name_wo_ext}_preview.jpg"
        preview_path = os.path.join(previews_dir, preview_filename)
        preview = img.copy()
        preview.thumbnail(PREVIEW_SIZE)
        preview.save(preview_path, "JPEG", quality=85)

        file_hash = calculate_file_hash(saved_path)
        existing = db.photos.find_one({"hash": file_hash})
        if existing:
            os.remove(saved_path)
            os.remove(preview_path)
            results.append({"file": filename_raw, "status": "duplicate"})
            continue

        doc = {
            "username": username,
            "folder": folder,
            "orig_filename": filename_raw,
            "saved_filename": saved_filename,
            "preview_filename": preview_filename,
            "hash": file_hash,
            "uploaded_at": datetime.utcnow(),
        }
        db.photos.insert_one(doc)
        results.append({"file": filename_raw, "status": "uploaded"})

    return jsonify({"results": results}), 200

@app.route("/photos", methods=["GET"])
def list_photos():
    page = int(request.args.get("page", 1))
    limit = int(request.args.get("limit", 10))
    folder = request.args.get("folder")

    query = {}
    if folder:
        query["folder"] = folder

    total = db.photos.count_documents(query)
    photos = list(
        db.photos.find(query, {"_id": 0})
        .skip((page - 1) * limit)
        .limit(limit)
    )

    return jsonify({
        "page": page,
        "limit": limit,
        "total": total,
        "pages": (total + limit - 1) // limit,  # округлення вгору
        "data": photos
    }), 200
@app.route("/folders", methods=["GET"])
def list_folders():
    pipeline = [
        {"$group": {"_id": "$folder", "count": {"$sum": 1}}},
        {"$sort": {"_id": 1}}
    ]
    result = list(db.photos.aggregate(pipeline))

    folders = [{"folder": r["_id"], "count": r["count"]} for r in result]

    return jsonify({
        "total_folders": len(folders),
        "folders": folders
    }), 200

@app.route("/download/<username>/<folder>/<orig_filename>", methods=["GET"])
def download_file(username, folder, orig_filename):
    photo = db.photos.find_one({"username": username, "folder": folder, "orig_filename": orig_filename})
    if not photo:
        return jsonify({"error": "File not found in DB"}), 404

    base_root = app.config["UPLOAD_ROOT"]
    file_path = os.path.join(base_root, username, "pictures", folder, photo["saved_filename"])

    if not os.path.exists(file_path):
        return jsonify({"error": "File not found on disk"}), 404

    return send_file(file_path, as_attachment=True)

@app.route("/download_preview/<username>/<folder>/<orig_filename>", methods=["GET"])
def download_preview(username, folder, orig_filename):
    photo = db.photos.find_one({"username": username, "folder": folder, "orig_filename": orig_filename})
    if not photo:
        return jsonify({"error": "Preview not found in DB"}), 404

    base_root = app.config["UPLOAD_ROOT"]
    preview_path = os.path.join(base_root, username, "previews", folder, photo["preview_filename"])

    if not os.path.exists(preview_path):
        return jsonify({"error": "Preview not found on disk"}), 404

    return send_file(preview_path, as_attachment=True)


@app.route("/photos/<folder>/<orig_filename>", methods=["DELETE"])
@jwt_required()
def delete_photo(folder, orig_filename):
    username = get_jwt_identity()
    photo = db.photos.find_one(_build_photo_query(username, folder, orig_filename))
    if not photo:
        return jsonify({"error": "Photo not found."}), 404

    _remove_photo_files(username, folder, photo)
    db.photos.delete_one({"_id": photo["_id"]})
    db.logs.insert_one({
        "action": "delete_photo",
        "email": username,
        "filename": photo["saved_filename"],
        "timestamp": datetime.utcnow(),
        "status": "success",
    })

    _remove_photo_from_analysis(username, folder, build_photo_id(photo))

    return jsonify({"status": "deleted"}), 200


@app.route("/photos/bulk-delete", methods=["POST"])
@jwt_required()
def bulk_delete_photos():
    username = get_jwt_identity()
    payload = request.get_json(silent=True) or {}
    photos = payload.get("photos") or []

    if not isinstance(photos, list) or not photos:
        return jsonify({"error": "No photos provided."}), 400

    results = []
    deleted = 0

    for item in photos:
        folder = item.get("folder") if isinstance(item, dict) else None
        filename = item.get("filename") if isinstance(item, dict) else None
        if not folder or not filename:
            results.append({"folder": folder, "filename": filename, "status": "invalid"})
            continue

        photo = db.photos.find_one(_build_photo_query(username, folder, filename))
        if not photo:
            results.append({"folder": folder, "filename": filename, "status": "not_found"})
            continue

        _remove_photo_files(username, folder, photo)
        db.photos.delete_one({"_id": photo["_id"]})
        _remove_photo_from_analysis(username, folder, build_photo_id(photo))
        deleted += 1
        results.append({"folder": folder, "filename": filename, "status": "deleted"})

    if deleted:
        db.logs.insert_one(
            {
                "action": "bulk_delete_photos",
                "email": username,
                "count": deleted,
                "timestamp": datetime.utcnow(),
                "status": "success",
            }
        )

    return jsonify({"deleted": deleted, "results": results}), 200


@app.route("/photos/move", methods=["POST"])
@jwt_required()
def move_photos():
    username = get_jwt_identity()
    payload = request.get_json(silent=True) or {}
    target_folder = payload.get("target_folder")
    photos = payload.get("photos") or []

    if not target_folder:
        return jsonify({"error": "Target folder is required."}), 400
    if not isinstance(photos, list) or not photos:
        return jsonify({"error": "No photos provided."}), 400

    base_root = app.config["UPLOAD_ROOT"]
    results = []
    moved = 0

    for item in photos:
        source_folder = item.get("folder") if isinstance(item, dict) else None
        filename = item.get("filename") if isinstance(item, dict) else None

        if not source_folder or not filename:
            results.append(
                {"folder": source_folder, "filename": filename, "status": "invalid"}
            )
            continue

        if source_folder == target_folder:
            results.append(
                {"folder": source_folder, "filename": filename, "status": "same_folder"}
            )
            continue

        photo = db.photos.find_one(_build_photo_query(username, source_folder, filename))
        if not photo:
            results.append(
                {"folder": source_folder, "filename": filename, "status": "not_found"}
            )
            continue

        _move_photo_files(base_root, username, source_folder, target_folder, photo)
        db.photos.update_one(
            {"_id": photo["_id"]},
            {"$set": {"folder": target_folder}},
        )

        _remove_photo_from_analysis(username, source_folder, build_photo_id(photo))
        moved += 1
        results.append(
            {
                "folder": source_folder,
                "filename": filename,
                "status": "moved",
                "target_folder": target_folder,
            }
        )

    if moved:
        db.logs.insert_one(
            {
                "action": "move_photos",
                "email": username,
                "count": moved,
                "target_folder": target_folder,
                "timestamp": datetime.utcnow(),
                "status": "success",
            }
        )

    return jsonify({"moved": moved, "results": results}), 200


@app.route("/download/bulk", methods=["POST"])
@jwt_required()
def bulk_download():
    username = get_jwt_identity()
    payload = request.get_json(silent=True) or {}
    photos = payload.get("photos") or []

    if not isinstance(photos, list) or not photos:
        return jsonify({"error": "No photos provided."}), 400

    base_root = app.config["UPLOAD_ROOT"]
    files_to_zip = []
    for item in photos:
        folder = item.get("folder") if isinstance(item, dict) else None
        filename = item.get("filename") if isinstance(item, dict) else None
        if not folder or not filename:
            continue
        photo = db.photos.find_one(_build_photo_query(username, folder, filename))
        if not photo:
            continue
        file_path = os.path.join(
            base_root, username, "pictures", folder, photo["saved_filename"]
        )
        if not os.path.exists(file_path):
            continue
        archive_name = os.path.join(folder, photo["orig_filename"])
        files_to_zip.append((file_path, archive_name))

    if not files_to_zip:
        return jsonify({"error": "No files available for download."}), 404

    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zip_buffer:
        for file_path, archive_name in files_to_zip:
            zip_buffer.write(file_path, arcname=archive_name)

    buffer.seek(0)
    download_name = f"photos-{datetime.utcnow().strftime('%Y%m%d-%H%M%S')}.zip"
    return send_file(buffer, as_attachment=True, download_name=download_name, mimetype="application/zip")


@app.route("/folders/<folder>", methods=["DELETE"])
@jwt_required()
def delete_folder(folder):
    username = get_jwt_identity()
    photos = list(db.photos.find({"username": username, "folder": folder}))
    if not photos:
        return jsonify({"error": "Folder not found or already empty."}), 404

    for photo in photos:
        _remove_photo_files(username, folder, photo)

    db.photos.delete_many({"username": username, "folder": folder})
    db.dhash_analyses.delete_one({"username": username, "album_id": folder})

    base_root = app.config["UPLOAD_ROOT"]
    pictures_dir = os.path.join(base_root, username, "pictures", folder)
    previews_dir = os.path.join(base_root, username, "previews", folder)
    shutil.rmtree(pictures_dir, ignore_errors=True)
    shutil.rmtree(previews_dir, ignore_errors=True)

    db.logs.insert_one({
        "action": "delete_folder",
        "email": username,
        "folder": folder,
        "timestamp": datetime.utcnow(),
        "status": "success",
    })

    return jsonify({"status": "deleted", "removed_photos": len(photos)}), 200


def _map_analysis_doc(doc):
    return {
        "album_id": doc.get("album_id"),
        "series": doc.get("series", []),
        "singles": doc.get("singles", []),
        "total_images": doc.get("total_images", 0),
        "compared_pairs": doc.get("compared_pairs", 0),
        "mean_distance": doc.get("mean_distance", 0),
        "max_distance": doc.get("max_distance"),
        "max_images": doc.get("max_images"),
        "updated_at": doc.get("updated_at").isoformat() if doc.get("updated_at") else None,
    }


def _load_album_entries(username, album_id, limit=None):
    entries = []
    cursor = (
        db.photos.find({"username": username, "folder": album_id})
        .sort("uploaded_at", 1)
    )
    for photo in cursor:
        base_root = app.config["UPLOAD_ROOT"]
        file_path = os.path.join(base_root, username, "pictures", album_id, photo["saved_filename"])
        if not os.path.exists(file_path):
            continue
        entries.append({"path": file_path, "id": build_photo_id(photo), "photo": photo})
        if limit is not None and len(entries) >= limit:
            break
    return entries


@app.route("/api/albums/<album_id>/analyze-dhash", methods=["POST"])
@jwt_required()
def analyze_album(album_id):
    username = get_jwt_identity()
    payload = request.get_json(silent=True) or {}

    # max_distance для dHash
    try:
        max_distance = int(payload.get("max_distance", DEFAULT_DHASH_MAX_DISTANCE))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid max_distance value."}), 400

    # max_images для обмеження кількості фото
    try:
        max_images = int(payload.get("max_images", DEFAULT_DHASH_MAX_IMAGES))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid max_images value."}), 400

    max_distance = max(0, min(max_distance, 64))  # 64 біти dHash
    max_images = max(1, min(max_images, 200))

    entries = _load_album_entries(username, album_id, max_images)
    if not entries:
        return jsonify({"error": "No images found for this album."}), 400

    try:
        raw_result = run_dhash_analysis(
            [entry["path"] for entry in entries],
            max_distance=max_distance,
            max_images=max_images,
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception:
        logging.exception("Failed to run dHash analysis", extra={"album": album_id, "user": username})
        return jsonify({"error": "Failed to analyze images."}), 500

    path_to_id = {entry["path"]: entry["id"] for entry in entries}
    converted_series = [
        {
            "series_id": series["series_id"],
            "image_ids": [path_to_id.get(image_path, image_path) for image_path in series["image_ids"]],
        }
        for series in raw_result.get("series", [])
    ]
    converted_singles = [
        path_to_id.get(image_path, image_path)
        for image_path in raw_result.get("singles", [])
    ]

    db.dhash_analyses.update_one(
        {"username": username, "album_id": album_id},
        {
            "$set": {
                "username": username,
                "album_id": album_id,
                "series": converted_series,
                "singles": converted_singles,
                "total_images": raw_result.get("total_images", len(entries)),
                "compared_pairs": raw_result.get("compared_pairs", 0),
                "mean_distance": raw_result.get("mean_distance", 0),
                "max_distance": raw_result.get("max_distance", max_distance),
                "max_images": raw_result.get("max_images", max_images),
                "updated_at": datetime.utcnow(),
            }
        },
        upsert=True,
    )

    return jsonify({"album_id": album_id, "status": "completed"}), 200


@app.route("/api/albums/<album_id>/analyze-quality", methods=["POST"])
@jwt_required()
def analyze_album_quality(album_id):
    username = get_jwt_identity()
    payload = request.get_json(silent=True) or {}

    try:
        max_images = int(payload.get("max_images", DEFAULT_QUALITY_MAX_IMAGES))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid max_images value."}), 400

    max_images = max(1, min(max_images, DEFAULT_QUALITY_MAX_IMAGES))

    entries = _load_album_entries(username, album_id, max_images)
    if not entries:
        return jsonify({"error": "No images found for this album."}), 400

    image_paths = [entry["path"] for entry in entries]

    try:
        quality_results = analyze_quality(image_paths)
    except Exception:
        logging.exception("Failed to run quality metrics", extra={"album": album_id, "user": username})
        quality_results = {}

    try:
        eye_results = analyze_eyes(image_paths)
    except Exception:
        logging.exception("Failed to run eye analysis", extra={"album": album_id, "user": username})
        eye_results = {}

    if not quality_results and not eye_results:
        return jsonify({"error": "Failed to analyze image quality."}), 500

    updated_at = datetime.utcnow()
    processed_paths = set()
    for entry in entries:
        metrics = quality_results.get(entry["path"], {})
        eyes = eye_results.get(entry["path"], {})
        if not metrics and not eyes:
            continue

        processed_paths.add(entry["path"])

        db.photos.update_one(
            {"_id": entry["photo"]["_id"]},
            {
                "$set": {
                    "sharpness": metrics.get("sharpness"),
                    "blur_extent": metrics.get("blur_extent"),
                    "brightness": metrics.get("brightness"),
                    "overexposed_ratio": metrics.get("overexposed_ratio"),
                    "underexposed_ratio": metrics.get("underexposed_ratio"),
                    "faces_count": eyes.get("faces_count"),
                    "closed_eyes_count": eyes.get("closed_eyes_count"),
                    "all_eyes_open": eyes.get("all_eyes_open"),
                    "quality_updated_at": updated_at,
                }
            },
        )

    return jsonify({
        "album_id": album_id,
        "status": "completed",
        "total_images": len(processed_paths),
    }), 200


@app.route("/api/albums/<album_id>/quality", methods=["GET"])
@jwt_required()
def get_album_quality(album_id):
    username = get_jwt_identity()

    photos = list(db.photos.find({"username": username, "folder": album_id}))
    if not photos:
        return jsonify({"error": "No photos found for this album."}), 404

    items = []
    latest_updated = None

    for photo in photos:
        quality_updated_at = photo.get("quality_updated_at")
        if quality_updated_at:
            latest_updated = max(latest_updated or quality_updated_at, quality_updated_at)

        items.append({
            "photo_id": build_photo_id(photo),
            "sharpness": photo.get("sharpness"),
            "blur_extent": photo.get("blur_extent"),
            "brightness": photo.get("brightness"),
            "overexposed_ratio": photo.get("overexposed_ratio"),
            "underexposed_ratio": photo.get("underexposed_ratio"),
            "faces_count": photo.get("faces_count"),
            "closed_eyes_count": photo.get("closed_eyes_count"),
            "all_eyes_open": photo.get("all_eyes_open"),
        })

    return jsonify({
        "album_id": album_id,
        "items": items,
        "updated_at": latest_updated.isoformat() if latest_updated else None,
    }), 200

@app.route("/api/albums/<album_id>/analysis-dhash", methods=["GET"])
@jwt_required()
def get_album_analysis(album_id):
    username = get_jwt_identity()
    doc = db.dhash_analyses.find_one({"username": username, "album_id": album_id})
    if not doc:
        return jsonify({"error": "Analysis not found."}), 404

    return jsonify(_map_analysis_doc(doc)), 200


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
