import os
import hashlib
from io import BytesIO
from datetime import datetime
from flask import Blueprint, request, jsonify, current_app, send_file, abort
from werkzeug.utils import secure_filename
from PIL import Image

file_bp = Blueprint("file_bp", __name__)

# === Config ===
ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp", "heic"}
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
PREVIEW_SIZE = (200, 200)
MAX_BATCH_FILES = 2000


# === Helpers ===
def allowed_file(filename: str) -> bool:
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def allowed_mime(file) -> bool:
    return file.mimetype in ALLOWED_MIME_TYPES


def ensure_dirs(base_root: str, username: str, folder: str = "default"):
    pictures_dir = os.path.join(base_root, username, "pictures", folder)
    previews_dir = os.path.join(base_root, username, "previews", folder)
    os.makedirs(pictures_dir, exist_ok=True)
    os.makedirs(previews_dir, exist_ok=True)
    return pictures_dir, previews_dir


def calculate_bytes_hash(payload: bytes) -> str:
    hash_md5 = hashlib.md5()
    hash_md5.update(payload)
    return hash_md5.hexdigest()


# === Upload one or more files ===
@file_bp.route("/upload", methods=["POST"])
def upload_file():
    username = request.form.get("username", "default_user")
    folder = request.form.get("folder", "default")
    base_root = current_app.config["UPLOAD_ROOT"]
    pictures_dir, previews_dir = ensure_dirs(base_root, username, folder)

    # Support both "photo" and "files"
    files = []
    if "photo" in request.files:
        files = [request.files["photo"]]
    elif "files" in request.files:
        files = request.files.getlist("files")

    if not files:
        return jsonify({"error": "No files provided"}), 400

    from app import db
    saved_files = []

    for file in files:
        filename_raw = secure_filename(file.filename)
        if filename_raw == "" or not allowed_file(filename_raw) or not allowed_mime(file):
            continue

        try:
            img = Image.open(file.stream)
            img.verify()
            file.stream.seek(0)
            img = Image.open(file.stream).convert("RGB")
        except Exception:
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
        saved_files.append(saved_filename)

    return jsonify({"uploaded": saved_files}), 200


# === Batch upload ===
@file_bp.route("/upload_batch", methods=["POST"])
def upload_batch():
    username = request.form.get("username", "default_user")
    folder = request.form.get("folder", "default")
    files = request.files.getlist("files")

    if not files:
        return jsonify({"error": "No files provided"}), 400
    if len(files) > MAX_BATCH_FILES:
        return jsonify({"error": f"Too many files. Max {MAX_BATCH_FILES}"}), 400

    base_root = current_app.config["UPLOAD_ROOT"]
    pictures_dir, previews_dir = ensure_dirs(base_root, username, folder)

    from app import db
    results = []

    for file in files:
        filename_raw = secure_filename(file.filename)
        if filename_raw == "" or not allowed_file(filename_raw) or not allowed_mime(file):
            results.append(
                {"file": filename_raw, "status": "skipped", "reason": "invalid_file_or_mime"}
            )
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


# === Download original ===
@file_bp.route("/download/<username>/<folder>/<orig_filename>", methods=["GET"])
def download_file(username, folder, orig_filename):
    from app import db
    photo = db.photos.find_one(
        {"username": username, "folder": folder, "orig_filename": orig_filename}
    )

    if not photo:
        return abort(404, description="File not found in DB")

    base_root = current_app.config["UPLOAD_ROOT"]
    file_path = os.path.join(base_root, username, "pictures", folder, photo["saved_filename"])

    if not os.path.exists(file_path):
        return abort(404, description=f"File not found: {file_path}")

    return send_file(file_path, as_attachment=True)


# === Download preview ===
@file_bp.route("/download_preview/<username>/<folder>/<orig_filename>", methods=["GET"])
def download_preview(username, folder, orig_filename):
    from app import db
    photo = db.photos.find_one(
        {"username": username, "folder": folder, "orig_filename": orig_filename}
    )

    if not photo:
        return abort(404, description="Preview not found in DB")

    base_root = current_app.config["UPLOAD_ROOT"]
    preview_path = os.path.join(base_root, username, "previews", folder, photo["preview_filename"])

    if not os.path.exists(preview_path):
        return abort(404, description=f"Preview not found: {preview_path}")

    return send_file(preview_path, as_attachment=True)
