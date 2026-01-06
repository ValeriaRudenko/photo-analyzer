import hashlib
import logging
import os
import shutil
import zipfile
from datetime import datetime
from io import BytesIO

from flask import Blueprint, current_app, jsonify, request, send_file
from flask_jwt_extended import get_jwt_identity, jwt_required
from PIL import Image
from werkzeug.utils import secure_filename


routes_bp = Blueprint("routes", __name__)
db = None

# === Config ===
ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp", "heic"}
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
PREVIEW_SIZE = (200, 200)

def init_routes(app, mongo_db):
    global db
    db = mongo_db
    app.register_blueprint(routes_bp)


# === Hash helper ===
def calculate_bytes_hash(payload: bytes) -> str:
    hash_md5 = hashlib.md5()
    hash_md5.update(payload)
    return hash_md5.hexdigest()


# === Validation ===
def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def allowed_mime(file):
    return file.mimetype in ALLOWED_MIME_TYPES


def ensure_dirs(username, folder="default"):
    base_root = current_app.config["UPLOAD_ROOT"]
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
    base_root = current_app.config["UPLOAD_ROOT"]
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


@routes_bp.route("/upload", methods=["POST"])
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

    # Convert via Pillow to verify a real image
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

    image_buffer = BytesIO()
    img.save(image_buffer, "JPEG", quality=90)
    image_bytes = image_buffer.getvalue()

    # Hash and duplicates
    file_hash = calculate_bytes_hash(image_bytes)
    existing = db.photos.find_one({"hash": file_hash})
    if existing:
        if existing.get("orig_filename") == filename_raw:
            return jsonify({"status": "duplicate", "existing_file": existing["saved_filename"]}), 200
        return jsonify({"status": "duplicate", "existing_file": existing["saved_filename"]}), 200

    # Save the main file
    with open(saved_path, "wb") as saved_file:
        saved_file.write(image_bytes)

    # Preview
    preview = img.copy()
    preview.thumbnail(PREVIEW_SIZE)
    preview_filename = f"{name_wo_ext}_preview.jpg"
    preview_path = os.path.join(previews_dir, preview_filename)
    preview.save(preview_path, "JPEG", quality=85)

    # Save to DB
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

    # ✅ Log the user action
    db.logs.insert_one({
        "action": "upload",
        "email": username,
        "filename": saved_filename,
        "timestamp": datetime.utcnow(),
        "status": "success"
    })

    return jsonify({"status": "uploaded", "filename": saved_filename}), 201


@routes_bp.route("/upload_batch", methods=["POST"])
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

        image_buffer = BytesIO()
        img.save(image_buffer, "JPEG", quality=90)
        image_bytes = image_buffer.getvalue()

        file_hash = calculate_bytes_hash(image_bytes)
        existing = db.photos.find_one({"hash": file_hash})
        if existing:
            results.append({"file": filename_raw, "status": "duplicate"})
            continue

        with open(saved_path, "wb") as saved_file:
            saved_file.write(image_bytes)

        preview_filename = f"{name_wo_ext}_preview.jpg"
        preview_path = os.path.join(previews_dir, preview_filename)
        preview = img.copy()
        preview.thumbnail(PREVIEW_SIZE)
        preview.save(preview_path, "JPEG", quality=85)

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


@routes_bp.route("/photos", methods=["GET"])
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
        "pages": (total + limit - 1) // limit,  # round up
        "data": photos
    }), 200


@routes_bp.route("/folders", methods=["GET"])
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


@routes_bp.route("/download/<username>/<folder>/<orig_filename>", methods=["GET"])
def download_file(username, folder, orig_filename):
    photo = db.photos.find_one({"username": username, "folder": folder, "orig_filename": orig_filename})
    if not photo:
        return jsonify({"error": "File not found in DB"}), 404

    base_root = current_app.config["UPLOAD_ROOT"]
    file_path = os.path.join(base_root, username, "pictures", folder, photo["saved_filename"])

    if not os.path.exists(file_path):
        return jsonify({"error": "File not found on disk"}), 404

    return send_file(file_path, as_attachment=True)


@routes_bp.route("/download_preview/<username>/<folder>/<orig_filename>", methods=["GET"])
def download_preview(username, folder, orig_filename):
    photo = db.photos.find_one({"username": username, "folder": folder, "orig_filename": orig_filename})
    if not photo:
        return jsonify({"error": "Preview not found in DB"}), 404

    base_root = current_app.config["UPLOAD_ROOT"]
    preview_path = os.path.join(base_root, username, "previews", folder, photo["preview_filename"])

    if not os.path.exists(preview_path):
        return jsonify({"error": "Preview not found on disk"}), 404

    return send_file(preview_path, as_attachment=True)


@routes_bp.route("/photos/<folder>/<orig_filename>", methods=["DELETE"])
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


@routes_bp.route("/photos/bulk-delete", methods=["POST"])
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


@routes_bp.route("/photos/move", methods=["POST"])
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

    base_root = current_app.config["UPLOAD_ROOT"]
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


@routes_bp.route("/download/bulk", methods=["POST"])
@jwt_required()
def bulk_download():
    username = get_jwt_identity()
    payload = request.get_json(silent=True) or {}
    photos = payload.get("photos") or []

    if not isinstance(photos, list) or not photos:
        return jsonify({"error": "No photos provided."}), 400

    base_root = current_app.config["UPLOAD_ROOT"]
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


@routes_bp.route("/folders/<folder>", methods=["DELETE"])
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

    base_root = current_app.config["UPLOAD_ROOT"]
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
