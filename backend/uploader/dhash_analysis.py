# dhash_analysis.py

from __future__ import annotations

import itertools
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Dict, List, Sequence, Tuple

import numpy as np
from PIL import Image


def _load_gray_for_dhash(path: str, size: Tuple[int, int]) -> np.ndarray | None:
    """
    Load image, convert to GRAYSCALE and resize for dHash.
    Converting to 'L' робить колір неважливим, тому кольорове і ч/б фото
    з однаковим вмістом дадуть майже однаковий хеш.
    """
    try:
        with Image.open(path) as img:
            gray = img.convert("L")          # 🔥 ключовий рядок: тільки grayscale
            gray = gray.resize(size, Image.LANCZOS)
            return np.asarray(gray, dtype=np.uint8)
    except Exception:
        return None


def _compute_dhash(gray: np.ndarray) -> int:
    """
    Обчислення dHash з уже підготовленого grayscale-изображення.
    Очікуємо масив розміру (height, width).
    """
    h, w = gray.shape
    # горизонтальні різниці (класичний dHash)
    diff = gray[:, 1:] > gray[:, :-1]  # (h, w-1) булевий

    # перетворюємо булеві значення в біти int
    bits = diff.flatten()
    hash_value = 0
    for bit in bits:
        hash_value = (hash_value << 1) | int(bit)
    return hash_value


def _hamming_distance(h1: int, h2: int) -> int:
    """Кількість відмінних бітів між двома dHash."""
    return (h1 ^ h2).bit_count()


def _build_series(image_ids: Sequence[str],
                  similar_pairs: Sequence[Tuple[int, int]]) -> Tuple[List[List[str]], List[str]]:
    adjacency: Dict[int, set[int]] = {idx: set() for idx in range(len(image_ids))}
    for i, j in similar_pairs:
        adjacency[i].add(j)
        adjacency[j].add(i)

    visited: set[int] = set()
    series_components: List[List[str]] = []
    singles: List[str] = []

    for idx, image_id in enumerate(image_ids):
        if idx in visited:
            continue

        neighbors = adjacency.get(idx, set())
        if not neighbors:
            singles.append(image_id)
            visited.add(idx)
            continue

        stack = [idx]
        component: List[str] = []
        while stack:
            current = stack.pop()
            if current in visited:
                continue
            visited.add(current)
            component.append(image_ids[current])
            for neighbor in adjacency.get(current, set()):
                if neighbor not in visited:
                    stack.append(neighbor)

        if len(component) >= 2:
            series_components.append(component)
        else:
            singles.extend(component)

    return series_components, singles


def run_dhash_analysis(
    image_paths: List[str],
    max_distance: int = 10,
    max_images: int = 5000,
    num_threads: int = 8,
    dhash_size: Tuple[int, int] = (9, 8),  # width, height; (9,8) → 64-бітний dHash
) -> Dict[str, Any]:
    """
    Аналіз схожості фото за dHash (по grayscale).

    max_distance — максимально допустима Hamming-відстань;
    чим більше значення, тим "менш строго" вважаємо фото схожими.
    """

    if max_images <= 0:
        raise ValueError("max_images must be greater than zero")

    limited_paths = image_paths[:max_images]
    if not limited_paths:
        raise ValueError("No images available for dHash analysis")

    total_images = len(limited_paths)
    max_workers = max(1, num_threads)

    # 1) Завантажуємо grayscale-картинки для dHash
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        gray_images = list(
            executor.map(lambda p: _load_gray_for_dhash(p, dhash_size), limited_paths)
        )

    valid_indices = [idx for idx, img in enumerate(gray_images) if img is not None]

    # 2) Обчислюємо dHash для кожного валідного зображення
    hashes: Dict[int, int] = {}
    for idx in valid_indices:
        hashes[idx] = _compute_dhash(gray_images[idx])  # type: ignore[arg-type]

    # 3) Порівнюємо всі пари
    index_pairs = list(itertools.combinations(valid_indices, 2))
    compared_pairs = len(index_pairs)

    distances: List[int] = []
    similar_pairs: List[Tuple[int, int]] = []

    for i, j in index_pairs:
        d = _hamming_distance(hashes[i], hashes[j])
        distances.append(d)
        if d <= max_distance:
            similar_pairs.append((i, j))

    series_components, singles = _build_series(limited_paths, similar_pairs)

    series = [
        {"series_id": f"s{idx}", "image_ids": component}
        for idx, component in enumerate(series_components, start=1)
    ]

    mean_distance = float(np.mean(distances)) if distances else 0.0

    return {
        "total_images": total_images,
        "compared_pairs": compared_pairs,
        "mean_distance": mean_distance,
        "max_distance": max_distance,
        "max_images": max_images,
        "series": series,
        "singles": singles,
    }
