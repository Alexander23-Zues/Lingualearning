import csv

import pytest

# The optional image preparation environment includes Pillow.
pytest.importorskip('PIL.Image')
from PIL import Image

from ml.scripts.prepare_fiftyone_photo_data import download_crops
from ml.scripts.prepare_photo_vocabulary_data import select_images


def test_excluding_previously_used_images_refills_the_class_quota(tmp_path):
    annotation = tmp_path / "annotations.csv"
    used = "a" * 16
    fresh = "b" * 16
    with annotation.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["ImageID", "LabelName", "IsGroupOf", "IsDepiction", "XMin", "YMin", "XMax", "YMax"])
        writer.writerows([[image_id, "label", 0, 0, .1, .1, .9, .9] for image_id in (used, fresh)])

    rows = select_images(annotation, "validation", 1, {"label": "book"}, 4, exclude_ids={used})
    assert [(row["id"], row["label"]) for row in rows] == [(fresh, "book")]


def test_fiftyone_downloads_only_requested_ids_and_exports_local_crops(tmp_path):
    calls = []

    def download(directory, split, **options):
        calls.append((split, options))
        data = directory / "data"
        data.mkdir(parents=True)
        for image_id in options["image_ids"]:
            Image.new("RGB", (20, 20), "green").save(data / f"{image_id}.jpg")

    rows = [{"id": "a" * 16, "split": "test", "label": "bottle", "bounds": [.2, .2, .8, .8]}]
    result = download_crops(rows, tmp_path, download)
    assert calls == [("test", {"version": "v7", "image_ids": ["a" * 16], "label_types": [], "num_workers": 8})]
    assert result[0]["dataset"] == "Open Images"
    assert result[0]["source_version"] == "V7"
    assert result[0]["retrieved_with"] == "FiftyOne"
    assert (tmp_path / result[0]["file"]).stat().st_size == 224 * 224 * 3
