from flask import Flask, request, jsonify
from flask_jwt_extended import JWTManager, create_access_token, jwt_required, get_jwt_identity
from werkzeug.security import generate_password_hash, check_password_hash
from pymongo import MongoClient
import datetime, os, re

app = Flask(__name__)
app.config["JWT_SECRET_KEY"] = "super-secret-key"  # ⚠️ замінити перед продом
client = MongoClient(os.environ.get("MONGO_URI"))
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
    app.run(host="0.0.0.0", port=5000)
