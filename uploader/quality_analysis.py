"""Utility for computing basic photo quality metrics."""
from __future__ import annotations

from typing import Dict, List

import numpy as np
from PIL import Image


def _load_grayscale_image(path: str) -> np.ndarray | None:
    """Load an image and return it as a grayscale numpy array.

    Returns None when the file cannot be opened or converted.
    """
    try:
        with Image.open(path) as img:
            gray = img.convert("L")
            return np.asarray(gray, dtype=np.float32)
    except Exception:
        return None


def _variance_of_laplacian(gray_image: np.ndarray) -> float:
    """Compute sharpness using the variance of a simple Laplacian approximation."""
    # Simple discrete Laplacian without additional dependencies
    shifted_up = np.roll(gray_image, 1, axis=0)
    shifted_down = np.roll(gray_image, -1, axis=0)
    shifted_left = np.roll(gray_image, 1, axis=1)
    shifted_right = np.roll(gray_image, -1, axis=1)

    laplacian = shifted_up + shifted_down + shifted_left + shifted_right - 4 * gray_image
    return float(np.var(laplacian))


def _blur_extent_from_sharpness(sharpness: float, reference: float) -> float:
    """Return a normalized blur extent in the range [0, 1].

    Value is close to 1 for very blurry (low sharpness) images and close to 0
    for sharp images. The `reference` parameter is chosen from the distribution
    of sharpness values for the current batch/album (e.g. 75th percentile),
    so that blur is meaningful relative to other photos.
    """
    if sharpness <= 0 or reference <= 0:
        return 1.0

    normalized_sharpness = sharpness / (sharpness + reference)
    blur_extent = 1.0 - normalized_sharpness
    return float(np.clip(blur_extent, 0.0, 1.0))


def _compute_exposure_ratios(gray_image: np.ndarray) -> tuple[float, float]:
    """Calculate the ratio of underexposed and overexposed pixels."""
    total_pixels = gray_image.size
    if total_pixels == 0:
        return 0.0, 0.0

    overexposed_ratio = float(np.sum(gray_image > 240) / total_pixels)
    underexposed_ratio = float(np.sum(gray_image < 15) / total_pixels)
    return overexposed_ratio, underexposed_ratio


def analyze_quality(image_paths: List[str]) -> Dict[str, Dict[str, float]]:
    """Analyze quality metrics for a list of image paths.

    Returns a mapping from file path to metric dictionary with keys:
    - sharpness
    - blur_extent
    - brightness
    - overexposed_ratio
    - underexposed_ratio

    Blur is computed *relative* to the distribution of sharpness values in this
    batch of images, so that 0 means "among the sharpest" and 1 means "among
    the blurriest" inside the album/series.
    """
    results: Dict[str, Dict[str, float]] = {}

    sharp_values: List[float] = []

    # First pass: read images, compute all metrics except blur_extent
    for path in image_paths:
        gray_image = _load_grayscale_image(path)
        if gray_image is None:
            continue

        sharpness = _variance_of_laplacian(gray_image)
        brightness = float(np.mean(gray_image))
        overexposed_ratio, underexposed_ratio = _compute_exposure_ratios(gray_image)

        results[path] = {
            "sharpness": sharpness,
            # Temporary value; will be updated after we compute `reference`
            "blur_extent": 0.0,
            "brightness": brightness,
            "overexposed_ratio": overexposed_ratio,
            "underexposed_ratio": underexposed_ratio,
        }

        sharp_values.append(sharpness)

    if not sharp_values:
        return results

    # Pick reference from actual sharpness values (e.g. 75th percentile)
    sharp_arr = np.array(sharp_values, dtype=np.float32)
    reference = float(np.percentile(sharp_arr, 75))  # tune to 50/80 if needed

    # Fallback in case all sharpness values are zero or extremely small
    if reference <= 0:
        reference = float(np.mean(sharp_arr) or 1.0)

    # Second pass: compute blur_extent based on sharpness + reference
    for path, metrics in results.items():
        sharpness = metrics["sharpness"]
        metrics["blur_extent"] = _blur_extent_from_sharpness(sharpness, reference=reference)

    return results
