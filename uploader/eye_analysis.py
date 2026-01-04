"""Eye state analysis utilities using MediaPipe Face Mesh."""
from __future__ import annotations

import logging
from typing import Dict, List

import numpy as np

try:
    import cv2
    import mediapipe as mp
except Exception as exc:  # pragma: no cover - env-specific dependency issues
    cv2 = None
    mp = None
    logging.warning("MediaPipe eye analysis unavailable: %s", exc)

# MediaPipe Face Mesh landmark indices for eyes
LEFT_EYE_LANDMARKS = [33, 160, 158, 133, 153, 144]
RIGHT_EYE_LANDMARKS = [362, 385, 387, 263, 373, 380]

# Threshold for determining whether an eye is closed based on EAR
EAR_THRESHOLD = 0.26


def _eye_aspect_ratio(landmarks: List[mp.framework.formats.landmark_pb2.NormalizedLandmark], width: int, height: int, indices: List[int]) -> float:
    """Compute the eye aspect ratio (EAR) for the given landmark indices."""

    points = [
        np.array([
            landmarks[idx].x * width,
            landmarks[idx].y * height,
        ])
        for idx in indices
    ]

    p1, p2, p3, p4, p5, p6 = points
    # EAR formula: (||p2 - p6|| + ||p3 - p5||) / (2 * ||p1 - p4||)
    horizontal_dist = np.linalg.norm(p1 - p4)
    if horizontal_dist == 0:
        return 0.0

    ear = (np.linalg.norm(p2 - p6) + np.linalg.norm(p3 - p5)) / (2.0 * horizontal_dist)
    return float(ear)


def _count_closed_eyes(landmarks_list, image_shape):
    height, width = image_shape[:2]
    closed_eyes = 0

    for face_landmarks in landmarks_list:
        left_ear = _eye_aspect_ratio(face_landmarks.landmark, width, height, LEFT_EYE_LANDMARKS)
        right_ear = _eye_aspect_ratio(face_landmarks.landmark, width, height, RIGHT_EYE_LANDMARKS)

        if left_ear < EAR_THRESHOLD:
            closed_eyes += 1
        if right_ear < EAR_THRESHOLD:
            closed_eyes += 1

    return closed_eyes


def analyze_eyes(image_paths: List[str]) -> Dict[str, Dict[str, float | int | bool]]:
    """Analyze eye state for a list of image paths.

    For each image returns:
      - faces_count: int
      - closed_eyes_count: int
      - all_eyes_open: bool
    """

    results: Dict[str, Dict[str, float | int | bool]] = {}
    if cv2 is None or mp is None:
        # Return neutral values so downstream logic can proceed without failing
        return {
            path: {"faces_count": 0, "closed_eyes_count": 0, "all_eyes_open": True}
            for path in image_paths
        }

    mp_face_mesh = mp.solutions.face_mesh

    with mp_face_mesh.FaceMesh(
        static_image_mode=True,
        refine_landmarks=True,
        max_num_faces=10,
        min_detection_confidence=0.5,
    ) as face_mesh:
        for path in image_paths:
            try:
                image_bgr = cv2.imread(path)
                if image_bgr is None:
                    results[path] = {
                        "faces_count": 0,
                        "closed_eyes_count": 0,
                        "all_eyes_open": True,
                    }
                    continue

                image_rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)
                result = face_mesh.process(image_rgb)
                face_landmarks = result.multi_face_landmarks or []

                faces_count = len(face_landmarks)
                if faces_count == 0:
                    results[path] = {
                        "faces_count": 0,
                        "closed_eyes_count": 0,
                        "all_eyes_open": True,
                    }
                    continue

                closed_eyes_count = _count_closed_eyes(face_landmarks, image_bgr.shape)
                results[path] = {
                    "faces_count": faces_count,
                    "closed_eyes_count": closed_eyes_count,
                    "all_eyes_open": closed_eyes_count == 0,
                }
            except Exception:
                # If processing fails, default to neutral values that do not penalize the photo
                results[path] = {
                    "faces_count": 0,
                    "closed_eyes_count": 0,
                    "all_eyes_open": True,
                }

    return results
