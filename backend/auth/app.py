from flask import Flask, request, jsonify
from flask_jwt_extended import JWTManager, create_access_token, jwt_required, get_jwt_identity
from werkzeug.security import generate_password_hash, check_password_hash
from flask_cors import CORS
import datetime, os, re

USE_IN_MEMORY_DB = os.environ.get("USE_IN_MEMORY_DB") == "1"

if USE_IN_MEMORY_DB:
    from mongomock import MongoClient  # type: ignore
else:
    from pymongo import MongoClient

app = Flask(__name__)
cors_origins = os.environ.get("CORS_ORIGINS", "*")
CORS(app, resources={r"/*": {"origins": cors_origins.split(",")}}, supports_credentials=True)
app.config["JWT_SECRET_KEY"] = "super-secret-key"  # ⚠️ замінити перед продом

mongo_uri = os.environ.get("MONGO_URI")
client = MongoClient(mongo_uri) if mongo_uri else MongoClient()
db = client["photo_analyzer"]
jwt = JWTManager(app)


@app.route("/register", methods=["POST"])
def register():
    data = request.get_json()
    email = data.get("email")
    password = data.get("password")

    if not email or not password:
        return jsonify({"error": "Email and password required"}), 400

    # 🔹 Перевірка формату email
    if not re.match(r"[^@]+@[^@]+\.[^@]+", email):
        return jsonify({"error": "Invalid email format"}), 400

    # 🔹 Перевірка складності пароля
    if len(password) < 8 or not re.search(r"[A-Z]", password) or not re.search(r"\d", password):
        return jsonify({
            "error": "Password must be at least 8 characters and include a number and uppercase letter"
        }), 400

    if db.users.find_one({"email": email}):
        return jsonify({"error": "User already exists"}), 400

    password_hash = generate_password_hash(password)

    db.users.insert_one({
        "email": email,
        "password_hash": password_hash,
        "created_at": datetime.datetime.utcnow()
    })

    # логування дії
    db.logs.insert_one({
        "action": "register",
        "email": email,
        "timestamp": datetime.datetime.utcnow(),
        "status": "success"
    })

    return jsonify({"status": "registered"}), 201


@app.route("/login", methods=["POST"])
def login():
    data = request.get_json()
    email = data.get("email")
    password = data.get("password")

    user = db.users.find_one({"email": email})
    if not user or not check_password_hash(user["password_hash"], password):
        db.logs.insert_one({
            "action": "login",
            "email": email,
            "timestamp": datetime.datetime.utcnow(),
            "status": "fail"
        })
        return jsonify({"error": "Invalid credentials"}), 401

    token = create_access_token(identity=email, expires_delta=datetime.timedelta(hours=6))

    db.logs.insert_one({
        "action": "login",
        "email": email,
        "timestamp": datetime.datetime.utcnow(),
        "status": "success"
    })

    return jsonify({"token": token}), 200


@app.route("/check_token", methods=["GET"])
@jwt_required()
def check_token():
    current_user = get_jwt_identity()
    return jsonify({"logged_in_as": current_user}), 200


@app.route("/logout", methods=["POST"])
@jwt_required()
def logout():
    """Умовний вихід користувача (JWT просто забувається на фронтенді)"""
    current_user = get_jwt_identity()

    db.logs.insert_one({
        "action": "logout",
        "email": current_user,
        "timestamp": datetime.datetime.utcnow(),
        "status": "success"
    })

    return jsonify({"status": "logged_out", "user": current_user}), 200


# 🔐 Обробка JWT-помилок (щоб не було некрасивих HTML відповідей)
@jwt.unauthorized_loader
def unauthorized_callback(callback):
    return jsonify({"error": "Missing or invalid token"}), 401

@jwt.invalid_token_loader
def invalid_token_callback(error):
    return jsonify({"error": "Invalid or corrupted token"}), 401

@jwt.expired_token_loader
def expired_token_callback(jwt_header, jwt_payload):
    return jsonify({"error": "Token has expired. Please log in again."}), 401


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
