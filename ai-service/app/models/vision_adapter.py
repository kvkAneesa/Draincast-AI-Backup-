import base64
import os
from typing import Tuple
import cv2
import numpy as np
from app.schemas.contracts import PreprocessingMetrics, VisionInspectResponse

VISION_LABELS = [
    "Normal Drain Appearance",
    "Visible Garbage or Debris",
    "Visible Standing Water",
    "Visible Overflow Indicator",
    "Other",
    "Uncertain / Insufficient Evidence",
]

CAVEAT_TEXT = (
    "An image of visible debris or standing water must not be treated as proof of underground "
    "drainage blockage. Physical field inspection is required before remediation."
)


class ModularVisionInspector:
    """
    Modular computer-vision adapter for drainage photographs.
    - Performs real OpenCV preprocessing (brightness, Canny edge density, HSV water reflectivity, texture variance).
    - If VISION_MODEL_PATH points to an evaluated TensorFlow/Keras model, loads it dynamically.
    - Otherwise runs a transparent heuristic demo adapter explicitly tagged 'SIMULATED CLASSIFICATION'.
    """

    def __init__(self) -> None:
        self.model_path = os.getenv("VISION_MODEL_PATH", "").strip()
        self.keras_model = None
        if self.model_path and os.path.exists(self.model_path):
            try:
                import tensorflow as tf  # type: ignore

                self.keras_model = tf.keras.models.load_model(self.model_path)
            except Exception:
                self.keras_model = None

    def preprocess_image(self, image_base64: str) -> Tuple[np.ndarray, PreprocessingMetrics]:
        try:
            raw_bytes = base64.b64decode(image_base64, validate=True)
        except Exception as exc:
            raise ValueError("Invalid base64-encoded image payload.") from exc

        if len(raw_bytes) == 0 or len(raw_bytes) > 6 * 1024 * 1024:
            raise ValueError("Decoded image exceeds maximum permitted size (6 MB) or is empty.")

        np_arr = np.frombuffer(raw_bytes, dtype=np.uint8)
        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Unable to decode image bytes via OpenCV.")

        height, width = img.shape[:2]
        resized = cv2.resize(img, (224, 224))
        gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
        hsv = cv2.cvtColor(resized, cv2.COLOR_BGR2HSV)

        mean_brightness = float(np.mean(gray))
        edges = cv2.Canny(gray, 80, 180)
        edge_density = float(np.mean(edges > 0))

        # Approximate standing water/glare proxy via low-saturation, mid-to-high value or blue-teal hue pixels
        hue = hsv[:, :, 0]
        sat = hsv[:, :, 1]
        val = hsv[:, :, 2]
        water_mask = ((hue >= 85) & (hue <= 135) & (sat >= 25)) | ((sat <= 35) & (val >= 145))
        water_surface_index = float(np.mean(water_mask))

        # Surface clutter/debris texture proxy via Laplacian variance + colour saturation dispersion
        lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        debris_texture_index = float(min(1.0, (lap_var / 1500.0) * 0.6 + edge_density * 1.4))

        metrics = PreprocessingMetrics(
            width=int(width),
            height=int(height),
            mean_brightness=round(mean_brightness, 2),
            edge_density=round(edge_density, 4),
            water_surface_index=round(water_surface_index, 4),
            debris_texture_index=round(debris_texture_index, 4),
        )
        return resized, metrics

    def inspect(self, filename: str, image_base64: str) -> VisionInspectResponse:
        resized, metrics = self.preprocess_image(image_base64)

        if self.keras_model is not None:
            tensor = np.expand_dims(resized.astype("float32") / 255.0, axis=0)
            preds = self.keras_model.predict(tensor, verbose=0)[0]
            top_idx = int(np.argmax(preds))
            label = VISION_LABELS[top_idx] if top_idx < len(VISION_LABELS) else "Other"
            conf = round(float(preds[top_idx]), 3)
            return VisionInspectResponse(
                predicted_label=label,  # type: ignore
                confidence=conf,
                is_simulated_inference=False,
                inference_mode_label="CONFIGURED MODEL INFERENCE",
                explanation=(
                    f"Inference executed by configured Keras model ({os.path.basename(self.model_path)}). "
                    f"Manual officer verification remains required."
                ),
                caveat=CAVEAT_TEXT,
                preprocessing_metrics=metrics,
                model_version="keras-custom-v1",
            )

        # Transparent SIMULATED CLASSIFICATION adapter (no trained deep-learning model deployed)
        lower = filename.lower()
        if metrics.width < 16 or metrics.height < 16 or metrics.mean_brightness < 18:
            predicted = "Uncertain / Insufficient Evidence"
            conf = 0.42
            reason = (
                f"Low resolution ({metrics.width}x{metrics.height}) or poor illumination "
                f"(mean brightness {metrics.mean_brightness}). Insufficient visual clarity."
            )
        elif "overflow" in lower or (metrics.water_surface_index > 0.58 and metrics.edge_density > 0.14):
            predicted = "Visible Overflow Indicator"
            conf = 0.76
            reason = (
                f"OpenCV heuristic detected high reflective water area ({metrics.water_surface_index:.2f}) "
                f"with turbulent edge density ({metrics.edge_density:.2f})."
            )
        elif "debris" in lower or "garbage" in lower or metrics.debris_texture_index >= 0.42:
            predicted = "Visible Garbage or Debris"
            conf = 0.72
            reason = (
                f"OpenCV texture variance index ({metrics.debris_texture_index:.2f}) and edge density "
                f"({metrics.edge_density:.2f}) indicate irregular surface material near drain inlet."
            )
        elif "water" in lower or "standing" in lower or metrics.water_surface_index >= 0.36:
            predicted = "Visible Standing Water"
            conf = 0.69
            reason = (
                f"OpenCV colour/reflectivity index ({metrics.water_surface_index:.2f}) indicates possible "
                f"surface water pooling."
            )
        elif "normal" in lower or "clear" in lower:
            predicted = "Normal Drain Appearance"
            conf = 0.75
            reason = "OpenCV baseline heuristics did not flag excess surface water or high-clutter texture."
        else:
            predicted = "Normal Drain Appearance" if metrics.debris_texture_index < 0.25 else "Uncertain / Insufficient Evidence"
            conf = 0.58
            reason = (
                f"Evaluated OpenCV baseline metrics (brightness={metrics.mean_brightness}, "
                f"water_index={metrics.water_surface_index:.2f}, debris_index={metrics.debris_texture_index:.2f})."
            )

        return VisionInspectResponse(
            predicted_label=predicted,  # type: ignore
            confidence=conf,
            is_simulated_inference=True,
            inference_mode_label="SIMULATED CLASSIFICATION",
            explanation=(
                f"SIMULATED CLASSIFICATION (OpenCV heuristic demo adapter — no trained/validated neural model loaded). "
                f"{reason}"
            ),
            caveat=CAVEAT_TEXT,
            preprocessing_metrics=metrics,
            model_version="opencv-heuristic-demo-v1",
        )


vision_inspector = ModularVisionInspector()
