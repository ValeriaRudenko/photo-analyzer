import os
import hashlib
from datetime import datetime
from flask import Flask, jsonify, request, send_file
from werkzeug.utils import secure_filename
from PIL import Image
import logging
from flask_jwt_extended import JWTManager, jwt_required, get_jwt_identity
from pymongo.errors import ServerSelectionTimeoutError
from flask_cors import CORS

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
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024

# === Конфіг ===
ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp", "heic"}
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
PREVIEW_SIZE = (200, 200)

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
    if len(files) > 20:
        return jsonify({"error": "Too many files. Max 20"}), 400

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

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
