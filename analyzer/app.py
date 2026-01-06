import os
from flask import Flask, jsonify
from flask_jwt_extended import JWTManager
from pymongo.errors import ServerSelectionTimeoutError
from flask_cors import CORS
from dotenv import load_dotenv

from routes import init_routes

load_dotenv()

USE_IN_MEMORY_DB = os.environ.get("USE_IN_MEMORY_DB") == "1"

if USE_IN_MEMORY_DB:
    from mongomock import MongoClient  # type: ignore
else:
    from pymongo import MongoClient



app = Flask(__name__)
cors_origins = os.environ.get("CORS_ORIGINS", "*")
CORS(app, resources={r"/*": {"origins": cors_origins.split(",")}}, supports_credentials=True)
# app.config["UPLOAD_ROOT"] = os.path.join(os.path.dirname(__file__), "public/media")
app.config["UPLOAD_ROOT"] = os.environ.get(
    "UPLOAD_ROOT",
    os.path.join(os.path.dirname(__file__), "public", "media")
)


app.config["JWT_SECRET_KEY"] = "super-secret-key"  # must match auth/app.py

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

init_routes(app, db)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
