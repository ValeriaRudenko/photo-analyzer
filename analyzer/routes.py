import logging
import os
from datetime import datetime

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from dhash_analysis import run_dhash_analysis
from eye_analysis import analyze_eyes
from quality_analysis import analyze_quality

routes_bp = Blueprint("routes", __name__)
db = None

# dHash config
DEFAULT_DHASH_MAX_DISTANCE = 10   # the larger, the less strict
DEFAULT_DHASH_MAX_IMAGES = 5000
DEFAULT_QUALITY_MAX_IMAGES = DEFAULT_DHASH_MAX_IMAGES


def init_routes(app, mongo_db):
    global db
    db = mongo_db
    app.register_blueprint(routes_bp)


def build_photo_id(photo_doc):
    return photo_doc.get("hash") or f"{photo_doc['username']}-{photo_doc['folder']}-{photo_doc['orig_filename']}"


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
        base_root = current_app.config["UPLOAD_ROOT"]
        file_path = os.path.join(base_root, username, "pictures", album_id, photo["saved_filename"])
        if not os.path.exists(file_path):
            continue
        entries.append({"path": file_path, "id": build_photo_id(photo), "photo": photo})
        if limit is not None and len(entries) >= limit:
            break
    return entries


@routes_bp.route("/api/albums/<album_id>/analyze-dhash", methods=["POST"])
@jwt_required()
def analyze_album(album_id):
    username = get_jwt_identity()
    payload = request.get_json(silent=True) or {}

    # max_distance for dHash
    try:
        max_distance = int(payload.get("max_distance", DEFAULT_DHASH_MAX_DISTANCE))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid max_distance value."}), 400

    # max_images to limit number of photos
    try:
        max_images = int(payload.get("max_images", DEFAULT_DHASH_MAX_IMAGES))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid max_images value."}), 400

    max_distance = max(0, min(max_distance, 64))  # 64 dHash bits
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


@routes_bp.route("/api/albums/<album_id>/analyze-quality", methods=["POST"])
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


@routes_bp.route("/api/albums/<album_id>/quality", methods=["GET"])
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


@routes_bp.route("/api/albums/<album_id>/analysis-dhash", methods=["GET"])
@jwt_required()
def get_album_analysis(album_id):
    username = get_jwt_identity()
    doc = db.dhash_analyses.find_one({"username": username, "album_id": album_id})
    if not doc:
        return jsonify({"error": "Analysis not found."}), 404

    return jsonify(_map_analysis_doc(doc)), 200
