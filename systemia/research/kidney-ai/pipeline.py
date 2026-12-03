#!/usr/bin/env python3
"""KIDNEY-001: artifact-aware multiscale anomaly baseline for open KPMP slides.

This is discovery software, not a diagnostic device. It deliberately separates
participants before fitting its robust reference distribution and emits only
review candidates, artifact flags, uncertainty proxies, and reproducibility
receipts. It never assigns a disease or clinical interpretation.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import os
import random
import statistics
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Sequence

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

try:
    import openslide
except ImportError:  # Unit tests can use ordinary images without OpenSlide.
    openslide = None


SCHEMA = "evercraft.kidney-ai.kidney-001.v1"
FEATURE_NAMES = (
    "tissue_fraction",
    "od_r_mean", "od_g_mean", "od_b_mean",
    "od_r_std", "od_g_std", "od_b_std",
    "gray_mean", "gray_std", "saturation_mean", "saturation_std",
    "gradient_mean", "gradient_p90", "laplacian_energy",
    "dark_fraction", "bright_fraction",
    "texture_scale_2", "texture_scale_4",
)


@dataclass(frozen=True)
class SlideRecord:
    participant_id: str
    file_name: str
    access: str
    stain: str
    split: str
    package_id: str
    source_url: str
    sha256: str


@dataclass
class PatchRecord:
    patch_id: str
    participant_id: str
    file_name: str
    split: str
    stain: str
    level: int
    x_level0: int
    y_level0: int
    width_level0: int
    height_level0: int
    features: np.ndarray
    artifact_reasons: tuple[str, ...]
    raw_score: float | None = None
    local_contrast: float | None = None
    anomaly_score: float | None = None
    uncertainty: float | None = None
    reliability: float | None = None


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def canonical_hash(value: object) -> str:
    body = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return "sha256:" + hashlib.sha256(body.encode("utf-8")).hexdigest()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def load_manifest(path: Path, input_dir: Path) -> list[SlideRecord]:
    required = {
        "participant_id", "file_name", "access", "stain", "split",
        "package_id", "source_url", "sha256",
    }
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        missing = required - set(reader.fieldnames or ())
        if missing:
            raise ValueError("manifest_missing_columns:" + ",".join(sorted(missing)))
        records = [SlideRecord(**{key: (row.get(key) or "").strip() for key in required}) for row in reader]
    if len(records) < 3:
        raise ValueError("at_least_three_slides_required")
    if any(record.access.lower() != "open" for record in records):
        raise ValueError("controlled_or_unverified_data_refused")
    if any(record.split not in {"development", "holdout"} for record in records):
        raise ValueError("split_must_be_development_or_holdout")
    if not any(record.split == "development" for record in records):
        raise ValueError("development_split_required")
    if not any(record.split == "holdout" for record in records):
        raise ValueError("holdout_split_required")
    file_names = [record.file_name for record in records]
    if len(file_names) != len(set(file_names)):
        raise ValueError("duplicate_file_name")
    by_patient: dict[str, set[str]] = defaultdict(set)
    for record in records:
        by_patient[record.participant_id].add(record.split)
    leaked = sorted(key for key, splits in by_patient.items() if len(splits) > 1)
    if leaked:
        raise ValueError("participant_split_leakage:" + ",".join(leaked))
    if len(by_patient) < 3:
        raise ValueError("at_least_three_participants_required")
    for record in records:
        slide_path = input_dir / record.file_name
        if not slide_path.is_file():
            raise FileNotFoundError("slide_missing:" + record.file_name)
        if not record.sha256 or sha256_file(slide_path) != record.sha256.lower():
            raise ValueError("slide_sha256_mismatch:" + record.file_name)
        if not record.source_url.startswith("https://atlas.kpmp.org/api/v1/file/download/"):
            raise ValueError("non_kpmp_source_url:" + record.file_name)
    return sorted(records, key=lambda item: (item.split, item.participant_id, item.file_name))


class SlideReader:
    def __init__(self, path: Path):
        self.path = path
        self._slide = None
        self._image = None
        if path.suffix.lower() == ".svs":
            if openslide is None:
                raise RuntimeError("openslide_required_for_svs")
            self._slide = openslide.OpenSlide(str(path))
            self.dimensions = tuple(map(int, self._slide.dimensions))
            self.level_dimensions = [tuple(map(int, dims)) for dims in self._slide.level_dimensions]
            self.level_downsamples = [float(value) for value in self._slide.level_downsamples]
            self.vendor = self._slide.properties.get("openslide.vendor", "unknown")
            self.mpp_x = _safe_float(self._slide.properties.get("openslide.mpp-x"))
            self.mpp_y = _safe_float(self._slide.properties.get("openslide.mpp-y"))
        else:
            self._image = Image.open(path).convert("RGB")
            self.dimensions = self._image.size
            self.level_dimensions = [self.dimensions]
            self.level_downsamples = [1.0]
            self.vendor = "pillow-fixture"
            self.mpp_x = None
            self.mpp_y = None

    def close(self) -> None:
        if self._slide is not None:
            self._slide.close()
        if self._image is not None:
            self._image.close()

    def level_near(self, downsample: float) -> int:
        return min(range(len(self.level_downsamples)), key=lambda i: abs(self.level_downsamples[i] - downsample))

    def read(self, level: int, x: int, y: int, size: int) -> Image.Image:
        downsample = self.level_downsamples[level]
        if self._slide is not None:
            return self._slide.read_region(
                (int(round(x * downsample)), int(round(y * downsample))),
                level,
                (size, size),
            ).convert("RGB")
        assert self._image is not None
        crop = self._image.crop((x, y, x + size, y + size))
        if crop.size != (size, size):
            canvas = Image.new("RGB", (size, size), "white")
            canvas.paste(crop, (0, 0))
            return canvas
        return crop

    def thumbnail(self, max_size: tuple[int, int]) -> Image.Image:
        if self._slide is not None:
            return self._slide.get_thumbnail(max_size).convert("RGB")
        assert self._image is not None
        image = self._image.copy()
        image.thumbnail(max_size)
        return image


def _safe_float(value: object) -> float | None:
    try:
        number = float(value)
        return number if math.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def _downsample_mean(array: np.ndarray, factor: int) -> np.ndarray:
    height = (array.shape[0] // factor) * factor
    width = (array.shape[1] // factor) * factor
    if height < factor or width < factor:
        return array
    trimmed = array[:height, :width]
    return trimmed.reshape(height // factor, factor, width // factor, factor).mean(axis=(1, 3))


def extract_features(image: Image.Image) -> tuple[np.ndarray, tuple[str, ...]]:
    rgb = np.asarray(image.convert("RGB"), dtype=np.float32) / 255.0
    maximum = rgb.max(axis=2)
    minimum = rgb.min(axis=2)
    saturation = np.divide(maximum - minimum, maximum + 1e-6)
    gray = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    tissue = (gray < 0.92) & (saturation > 0.035)
    tissue_fraction = float(tissue.mean())
    sample = tissue
    if sample.sum() < 32:
        sample = np.ones_like(tissue, dtype=bool)
    optical_density = -np.log((rgb + 1.0 / 255.0).clip(1.0 / 255.0, 1.0))
    od_pixels = optical_density[sample]
    gray_pixels = gray[sample]
    sat_pixels = saturation[sample]
    gy, gx = np.gradient(gray)
    gradient = np.hypot(gx, gy)
    laplacian = (
        -4.0 * gray[1:-1, 1:-1]
        + gray[:-2, 1:-1] + gray[2:, 1:-1]
        + gray[1:-1, :-2] + gray[1:-1, 2:]
    )
    dark_fraction = float((gray_pixels < 0.18).mean())
    bright_fraction = float((gray_pixels > 0.92).mean())
    red_pen = (rgb[:, :, 0] > 0.48) & (rgb[:, :, 0] > 1.35 * rgb[:, :, 1]) & (saturation > 0.45)
    blue_pen = (rgb[:, :, 2] > 0.42) & (rgb[:, :, 2] > 1.35 * rgb[:, :, 0]) & (saturation > 0.45)
    pen_fraction = float((red_pen | blue_pen).mean())
    texture_scale_2 = float(np.std(_downsample_mean(gray, 2)))
    texture_scale_4 = float(np.std(_downsample_mean(gray, 4)))
    vector = np.array([
        tissue_fraction,
        *od_pixels.mean(axis=0).tolist(),
        *od_pixels.std(axis=0).tolist(),
        float(gray_pixels.mean()), float(gray_pixels.std()),
        float(sat_pixels.mean()), float(sat_pixels.std()),
        float(gradient[sample].mean()), float(np.quantile(gradient[sample], 0.9)),
        float(np.mean(np.square(laplacian))),
        dark_fraction, bright_fraction,
        texture_scale_2, texture_scale_4,
    ], dtype=np.float64)
    reasons: list[str] = []
    if tissue_fraction < 0.12:
        reasons.append("background_or_sparse_tissue")
    if dark_fraction > 0.22:
        reasons.append("dark_fold_or_crush_proxy")
    if pen_fraction > 0.012:
        reasons.append("pen_or_ink_proxy")
    if tissue_fraction > 0.35 and vector[11] < 0.008:
        reasons.append("blur_or_focus_proxy")
    if not np.isfinite(vector).all():
        reasons.append("nonfinite_feature")
    return vector, tuple(reasons)


def scan_slide(record: SlideRecord, input_dir: Path, patch_size: int, stride: int) -> tuple[list[PatchRecord], dict, dict[str, Image.Image]]:
    reader = SlideReader(input_dir / record.file_name)
    patches: list[PatchRecord] = []
    held_images: dict[str, Image.Image] = {}
    try:
        level = reader.level_near(4.0)
        level_width, level_height = reader.level_dimensions[level]
        downsample = reader.level_downsamples[level]
        xs = list(range(0, max(1, level_width - patch_size + 1), stride))
        ys = list(range(0, max(1, level_height - patch_size + 1), stride))
        if not xs or not ys:
            raise ValueError("slide_smaller_than_patch:" + record.file_name)
        for y in ys:
            for x in xs:
                image = reader.read(level, x, y, patch_size)
                features, reasons = extract_features(image)
                x0, y0 = int(round(x * downsample)), int(round(y * downsample))
                extent = int(round(patch_size * downsample))
                patch_id = hashlib.sha256(
                    f"{record.file_name}\0{level}\0{x0}\0{y0}\0{extent}".encode()
                ).hexdigest()[:24]
                patches.append(PatchRecord(
                    patch_id=patch_id,
                    participant_id=record.participant_id,
                    file_name=record.file_name,
                    split=record.split,
                    stain=record.stain,
                    level=level,
                    x_level0=x0,
                    y_level0=y0,
                    width_level0=extent,
                    height_level0=extent,
                    features=features,
                    artifact_reasons=reasons,
                ))
                if record.split == "holdout" and not reasons:
                    held_images[patch_id] = image.copy()
        metadata = {
            "file_name": record.file_name,
            "participant_id": record.participant_id,
            "split": record.split,
            "dimensions_level0": list(reader.dimensions),
            "analysis_level": level,
            "analysis_dimensions": list(reader.level_dimensions[level]),
            "analysis_downsample": downsample,
            "mpp_x": reader.mpp_x,
            "mpp_y": reader.mpp_y,
            "vendor": reader.vendor,
            "patches": len(patches),
        }
        return patches, metadata, held_images
    finally:
        reader.close()


def robust_model(rows: Sequence[PatchRecord]) -> tuple[np.ndarray, np.ndarray]:
    matrix = np.stack([row.features for row in rows if not row.artifact_reasons])
    if matrix.shape[0] < 12:
        raise ValueError("insufficient_clean_development_patches")
    median = np.median(matrix, axis=0)
    mad = np.median(np.abs(matrix - median), axis=0) * 1.4826
    floor = np.maximum(np.abs(median) * 0.02, 1e-4)
    return median, np.maximum(mad, floor)


def robust_score(features: np.ndarray, model: tuple[np.ndarray, np.ndarray]) -> float:
    median, scale = model
    z = np.abs((features - median) / scale)
    return float(np.sqrt(np.mean(np.square(np.minimum(z, 12.0)))))


def score_patches(patches: list[PatchRecord]) -> dict:
    development = [row for row in patches if row.split == "development" and not row.artifact_reasons]
    holdout = [row for row in patches if row.split == "holdout" and not row.artifact_reasons]
    model = robust_model(development)
    dev_patients = sorted({row.participant_id for row in development})
    bootstrap_models: list[tuple[np.ndarray, np.ndarray]] = []
    for excluded in dev_patients:
        subset = [row for row in development if row.participant_id != excluded]
        if len(subset) >= 12:
            bootstrap_models.append(robust_model(subset))
    if not bootstrap_models:
        bootstrap_models = [model]
    for row in patches:
        if row.artifact_reasons:
            continue
        scores = np.array([robust_score(row.features, item) for item in bootstrap_models])
        row.raw_score = robust_score(row.features, model)
        row.uncertainty = float(scores.max() - scores.min()) if len(scores) > 1 else 0.0
        row.reliability = float(1.0 / (1.0 + row.uncertainty))
    by_slide: dict[str, list[PatchRecord]] = defaultdict(list)
    for row in patches:
        if row.raw_score is not None:
            by_slide[row.file_name].append(row)
    for rows in by_slide.values():
        positions = {(row.x_level0, row.y_level0): row for row in rows}
        x_steps = sorted({row.x_level0 for row in rows})
        y_steps = sorted({row.y_level0 for row in rows})
        dx = statistics.median([b - a for a, b in zip(x_steps, x_steps[1:])]) if len(x_steps) > 1 else 1
        dy = statistics.median([b - a for a, b in zip(y_steps, y_steps[1:])]) if len(y_steps) > 1 else 1
        for row in rows:
            neighbor_scores = []
            for oy in (-dy, 0, dy):
                for ox in (-dx, 0, dx):
                    if ox == 0 and oy == 0:
                        continue
                    neighbor = positions.get((row.x_level0 + ox, row.y_level0 + oy))
                    if neighbor is not None and neighbor.raw_score is not None:
                        neighbor_scores.append(neighbor.raw_score)
            if len(neighbor_scores) >= 3:
                center = float(np.median(neighbor_scores))
                spread = float(np.median(np.abs(np.asarray(neighbor_scores) - center)) * 1.4826)
                row.local_contrast = abs(row.raw_score - center) / max(spread, 0.1)
            else:
                row.local_contrast = 0.0
            row.anomaly_score = 0.75 * row.raw_score + 0.25 * min(row.local_contrast, 12.0)
    return {
        "development_clean_patches": len(development),
        "holdout_clean_patches": len(holdout),
        "development_participants": dev_patients,
        "bootstrap_reference_models": len(bootstrap_models),
        "feature_names": list(FEATURE_NAMES),
        "reference_median": model[0].tolist(),
        "reference_scale": model[1].tolist(),
    }


def rankdata(values: Sequence[float]) -> np.ndarray:
    order = np.argsort(values)
    ranks = np.empty(len(values), dtype=float)
    ranks[order] = np.arange(len(values), dtype=float)
    return ranks


def spearman(values_a: Sequence[float], values_b: Sequence[float]) -> float | None:
    if len(values_a) < 3 or len(values_a) != len(values_b):
        return None
    a, b = rankdata(values_a), rankdata(values_b)
    if np.std(a) == 0 or np.std(b) == 0:
        return None
    return float(np.corrcoef(a, b)[0, 1])


def run_controls(patches: list[PatchRecord], held_images: dict[str, Image.Image], model: tuple[np.ndarray, np.ndarray], top_k: int) -> dict:
    holdout_all = [row for row in patches if row.split == "holdout" and row.patch_id in held_images]
    # A deterministic bounded sample keeps the control runtime practical while
    # preserving the full holdout ranking. Biological review candidates are not
    # selected by this sampling step.
    holdout = sorted(holdout_all, key=lambda row: row.patch_id)[:64]
    baseline_scores = [float(row.anomaly_score) for row in holdout]
    perturbed_scores: list[float] = []
    pen_detected = 0
    blur_detected = 0
    background_detected = 0
    for row in holdout:
        image = held_images[row.patch_id]
        rgb = np.asarray(image, dtype=np.float32)
        bright = Image.fromarray(np.clip(rgb * 1.05, 0, 255).astype(np.uint8), "RGB")
        features, _ = extract_features(bright)
        perturbed_scores.append(robust_score(features, model))
        pen = image.copy()
        draw = ImageDraw.Draw(pen)
        draw.line((0, 0, pen.width - 1, pen.height - 1), fill=(0, 20, 255), width=max(6, pen.width // 24))
        _, pen_reasons = extract_features(pen)
        pen_detected += int("pen_or_ink_proxy" in pen_reasons)
        blur = image.resize((max(8, image.width // 16), max(8, image.height // 16))).resize(image.size)
        _, blur_reasons = extract_features(blur)
        blur_detected += int("blur_or_focus_proxy" in blur_reasons)
        white = Image.new("RGB", image.size, "white")
        _, white_reasons = extract_features(white)
        background_detected += int("background_or_sparse_tissue" in white_reasons)
    k = min(top_k, len(holdout))
    base_top = {holdout[i].patch_id for i in np.argsort(baseline_scores)[-k:]}
    pert_top = {holdout[i].patch_id for i in np.argsort(perturbed_scores)[-k:]}
    union = base_top | pert_top
    return {
        "control_scope": "non_biological_pipeline_controls_only",
        "brightness_perturbation_rank_spearman": spearman(baseline_scores, perturbed_scores),
        "brightness_perturbation_top_k_jaccard": (len(base_top & pert_top) / len(union)) if union else None,
        "artifact_injection_cases": len(holdout),
        "pen_injection_detection_rate": pen_detected / len(holdout) if holdout else None,
        "blur_injection_detection_rate": blur_detected / len(holdout) if holdout else None,
        "background_injection_detection_rate": background_detected / len(holdout) if holdout else None,
        "biological_ground_truth_used": False,
        "clinical_performance_estimated": False,
    }


def write_csv(path: Path, patches: Iterable[PatchRecord]) -> None:
    fields = [
        "patch_id", "participant_id", "file_name", "split", "stain", "level",
        "x_level0", "y_level0", "width_level0", "height_level0",
        "artifact_reasons", "raw_score", "local_contrast", "anomaly_score",
        "uncertainty", "reliability", *FEATURE_NAMES,
    ]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for row in patches:
            payload = {
                "patch_id": row.patch_id,
                "participant_id": row.participant_id,
                "file_name": row.file_name,
                "split": row.split,
                "stain": row.stain,
                "level": row.level,
                "x_level0": row.x_level0,
                "y_level0": row.y_level0,
                "width_level0": row.width_level0,
                "height_level0": row.height_level0,
                "artifact_reasons": ";".join(row.artifact_reasons),
                "raw_score": row.raw_score,
                "local_contrast": row.local_contrast,
                "anomaly_score": row.anomaly_score,
                "uncertainty": row.uncertainty,
                "reliability": row.reliability,
            }
            payload.update({name: float(value) for name, value in zip(FEATURE_NAMES, row.features)})
            writer.writerow(payload)


def render_evidence(input_dir: Path, output_dir: Path, records: list[SlideRecord], patches: list[PatchRecord], top_k: int) -> dict:
    ranked = sorted(
        (row for row in patches if row.split == "holdout" and row.anomaly_score is not None),
        key=lambda row: (-float(row.anomaly_score), row.patch_id),
    )
    selected = ranked[:top_k]
    patch_dir = output_dir / "top_patches"
    patch_dir.mkdir(exist_ok=True)
    tiles: list[tuple[PatchRecord, Image.Image]] = []
    for rank, row in enumerate(selected, start=1):
        reader = SlideReader(input_dir / row.file_name)
        try:
            downsample = reader.level_downsamples[row.level]
            x = int(round(row.x_level0 / downsample))
            y = int(round(row.y_level0 / downsample))
            size = max(1, int(round(row.width_level0 / downsample)))
            image = reader.read(row.level, x, y, size)
        finally:
            reader.close()
        filename = f"{rank:03d}_{row.patch_id}.png"
        image.save(patch_dir / filename)
        tiles.append((row, image))
    if tiles:
        cell_w, cell_h = 280, 320
        columns = min(4, len(tiles))
        rows = math.ceil(len(tiles) / columns)
        sheet = Image.new("RGB", (columns * cell_w, rows * cell_h), "white")
        draw = ImageDraw.Draw(sheet)
        for index, (row, image) in enumerate(tiles):
            thumb = ImageOps.contain(image, (cell_w - 16, cell_h - 60))
            x = (index % columns) * cell_w + 8
            y = (index // columns) * cell_h + 8
            sheet.paste(thumb, (x, y))
            draw.text((x, y + cell_h - 48), f"{index + 1}. {row.patch_id} score={row.anomaly_score:.3f}", fill="black")
            draw.text((x, y + cell_h - 30), f"unc={row.uncertainty:.3f} rel={row.reliability:.3f}", fill="black")
        sheet.save(output_dir / "holdout_top_candidates.png")
    heatmaps = []
    by_file: dict[str, list[PatchRecord]] = defaultdict(list)
    for row in selected:
        by_file[row.file_name].append(row)
    record_by_file = {record.file_name: record for record in records}
    for file_name, rows in by_file.items():
        reader = SlideReader(input_dir / file_name)
        try:
            image = reader.thumbnail((1000, 800))
            scale_x = image.width / reader.dimensions[0]
            scale_y = image.height / reader.dimensions[1]
        finally:
            reader.close()
        draw = ImageDraw.Draw(image, "RGBA")
        for row in rows:
            x0 = int(row.x_level0 * scale_x)
            y0 = int(row.y_level0 * scale_y)
            x1 = int((row.x_level0 + row.width_level0) * scale_x)
            y1 = int((row.y_level0 + row.height_level0) * scale_y)
            draw.rectangle((x0, y0, x1, y1), outline=(255, 30, 30, 230), width=4)
            draw.text((x0 + 3, y0 + 3), f"{row.anomaly_score:.2f}", fill=(255, 255, 0, 255))
        safe_name = hashlib.sha256(file_name.encode()).hexdigest()[:12]
        target = output_dir / f"holdout_map_{safe_name}.png"
        image.save(target)
        heatmaps.append({"file_name": file_name, "participant_id": record_by_file[file_name].participant_id, "output": target.name})
    return {
        "ranked_holdout_candidates": len(ranked),
        "top_candidates_rendered": len(selected),
        "contact_sheet": "holdout_top_candidates.png" if tiles else None,
        "slide_maps": heatmaps,
    }


def run(args: argparse.Namespace) -> dict:
    input_dir = Path(args.input_dir).resolve()
    output_dir = Path(args.output_dir).resolve()
    manifest_path = Path(args.manifest).resolve()
    if output_dir == input_dir or input_dir in output_dir.parents:
        raise ValueError("output_must_not_be_inside_input")
    output_dir.mkdir(parents=True, exist_ok=True)
    records = load_manifest(manifest_path, input_dir)
    patches: list[PatchRecord] = []
    slide_metadata: list[dict] = []
    held_images: dict[str, Image.Image] = {}
    for record in records:
        rows, metadata, images = scan_slide(record, input_dir, args.patch_size, args.stride)
        patches.extend(rows)
        slide_metadata.append(metadata)
        held_images.update(images)
    model_info = score_patches(patches)
    model = (
        np.asarray(model_info["reference_median"], dtype=float),
        np.asarray(model_info["reference_scale"], dtype=float),
    )
    controls = run_controls(patches, held_images, model, args.top_k)
    visuals = render_evidence(input_dir, output_dir, records, patches, args.top_k)
    write_csv(output_dir / "ranked_patches.csv", sorted(
        patches,
        key=lambda row: (row.anomaly_score is None, -(row.anomaly_score or -1), row.patch_id),
    ))
    artifact_counts = Counter(reason for row in patches for reason in row.artifact_reasons)
    clean_holdout = [row for row in patches if row.split == "holdout" and row.anomaly_score is not None]
    summary = {
        "schema": SCHEMA,
        "mission": "KIDNEY-001",
        "status": "completed_baseline_no_biological_claim",
        "generated_at": utc_now(),
        "objective": "Test an artifact-aware multiscale anomaly-ranking baseline on open KPMP whole-slide images with patient-level separation.",
        "claims_boundary": {
            "novel_biological_finding_claimed": False,
            "clinical_significance_claimed": False,
            "diagnostic_use_authorized": False,
            "expert_pathology_review_completed": False,
        },
        "data": {
            "slides": len(records),
            "participants": len({record.participant_id for record in records}),
            "development_participants": len({record.participant_id for record in records if record.split == "development"}),
            "holdout_participants": len({record.participant_id for record in records if record.split == "holdout"}),
            "all_access_open": True,
            "controlled_data_used": False,
            "manifest_sha256": sha256_file(manifest_path),
        },
        "patches": {
            "total": len(patches),
            "clean": sum(not row.artifact_reasons for row in patches),
            "artifact_flagged": sum(bool(row.artifact_reasons) for row in patches),
            "artifact_reason_counts": dict(sorted(artifact_counts.items())),
            "holdout_ranked": len(clean_holdout),
        },
        "model": model_info,
        "controls": controls,
        "visual_evidence": visuals,
        "limitations": [
            "Three-slide frozen H&E pilot is too small for biological or clinical conclusions.",
            "Artifact gates are engineering proxies and require renal pathologist review.",
            "Uncertainty measures model/reference instability, not calibrated biological probability.",
            "No labeled discovery truth or expert-confirmed anomaly set was available in KIDNEY-001.",
            "Frozen-section appearance may not generalize to routine paraffin H&E, PAS, silver, trichrome, or toluidine blue slides.",
        ],
    }
    provenance = {
        "schema": "evercraft.kidney-ai.provenance.v1",
        "generated_at": summary["generated_at"],
        "software": {
            "pipeline_sha256": sha256_file(Path(__file__)),
            "numpy": np.__version__,
            "pillow": Image.__version__,
            "openslide_python": getattr(openslide, "__version__", None),
        },
        "parameters": {
            "patch_size": args.patch_size,
            "stride": args.stride,
            "top_k": args.top_k,
            "analysis_target_downsample": 4.0,
        },
        "slides": [
            {
                **record.__dict__,
                "local_sha256_verified": True,
                "metadata": next(item for item in slide_metadata if item["file_name"] == record.file_name),
            }
            for record in records
        ],
    }
    summary["provenance_ref"] = canonical_hash(provenance)
    summary["result_ref"] = canonical_hash({key: value for key, value in summary.items() if key != "result_ref"})
    (output_dir / "provenance.json").write_text(json.dumps(provenance, indent=2) + "\n", encoding="utf-8")
    (output_dir / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    for image in held_images.values():
        image.close()
    return summary


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", required=True)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--patch-size", type=int, default=256)
    parser.add_argument("--stride", type=int, default=64)
    parser.add_argument("--top-k", type=int, default=12)
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if args.patch_size < 64 or args.patch_size > 2048:
        raise SystemExit("patch_size_out_of_range")
    if args.stride < 32 or args.stride > args.patch_size * 2:
        raise SystemExit("stride_out_of_range")
    if args.top_k < 1 or args.top_k > 100:
        raise SystemExit("top_k_out_of_range")
    result = run(args)
    print(json.dumps({
        "schema": SCHEMA,
        "status": result["status"],
        "result_ref": result["result_ref"],
        "output_dir": str(Path(args.output_dir).resolve()),
    }, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
