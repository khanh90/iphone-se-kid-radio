#!/usr/bin/env python3
"""
Extract MP3 zips from FileNghe/ into webapp/audio/<channel_id>/NNN.mp3
with ASCII-safe paths and clean UTF-8 NFC Vietnamese/English titles in catalog.json.
"""

import json
import os
import re
import shutil
import unicodedata
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "FileNghe")
AUDIO_DIR = os.path.join(ROOT, "webapp", "audio")

CHANNEL_SPECS = [
    ("ThoMamNon.zip",              "tho-mam-non",        "📖", "FM 88.5", "Thơ Mầm Non"),
    ("GOC SAN VA KHOANG TROI.zip", "goc-san-khoang-troi","🌿", "FM 91.5", "Góc Sân & Khoảng Trời"),
    ("XuanMai.zip",                "nhac-xuan-mai",      "🎵", "FM 95.0", "Nhạc Xuân Mai"),
    ("LittleFingerSong.zip",       "little-finger-song", "🖐️", "FM 98.5", "Little Finger Song"),
    ("English Song.zip",           "english-song",       "🇬🇧", "FM 102.0","English Song"),
    ("QuyTacDanBe",                "quy-tac-dan-be",     "🌟", "FM 105.5","Quy Tắc Dặn Bé"),
    ("Nhac",                       "nhac-hay",           "🎶", "FM 107.5","Nhạc Hay Của Bé"),
    ("BangChuCai",                 "bang-chu-cai",       "📺", "TV 01",   "Video Bảng Chữ Cái"),
]

SUPPORTED_EXTS = (".mp3", ".m4a", ".mp4")


def fix_zip_filename(info: zipfile.ZipInfo) -> str:
    """Decode zip entry name properly into UTF-8 NFC (fixes CP437 mojibake)."""
    name = info.filename
    # If UTF-8 flag (0x800) wasn't set, zipfile decoded raw bytes as cp437
    if not (info.flag_bits & 0x800):
        try:
            name = name.encode("cp437").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
    return unicodedata.normalize("NFC", name)


def clean_title(filename: str, strip_leading_num: bool = True) -> str:
    base = os.path.splitext(os.path.basename(filename))[0]
    # Remove YouTube downloader prefixes like "YTDown.com_YouTube_Media_hzSa-dUKl5o_"
    base = re.sub(r"^YTDown\.com_YouTube_Media_[A-Za-z0-9_-]{8,14}_", "", base, flags=re.IGNORECASE)
    # Remove trailing quality / bitrate suffixes like "_002_720p", "_010_256k", "_009_vbr"
    base = re.sub(r"(?:_\d{2,3})?_(?:360p|480p|720p|1080p|2160p|\d{2,4}k|vbr)$", "", base, flags=re.IGNORECASE)
    # Remove trailing random upload suffixes like _gs8s, _4hed5, _(new)
    base = re.sub(r"_[a-z0-9]{4,6}$", "", base, flags=re.IGNORECASE)
    base = re.sub(r"_\(new\)$", "", base, flags=re.IGNORECASE)
    # Remove leading track numbering like "01. ", "3.11", "8 "
    if strip_leading_num:
        base = re.sub(r"^\d+(?:\.\d+)?[\.\-\s_]+", "", base)
    # Fix common underscores used as apostrophes ("I_m" -> "I'm", "You_re" -> "You're")
    base = re.sub(r"\b([A-Za-z]+)_([a-z]{1,2})\b", r"\1'\2", base)
    base = base.replace("_", " ").strip()
    # Replace hyphenated slugs like "Bảng-chữ-cái" with spaces, keeping " - " separators
    if "-" in base and " - " not in base:
        base = base.replace("-", " ")
    base = re.sub(r"\s+", " ", base).strip()
    return base or "Bài học Offline"


def natural_sort_key(s: str):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", s)]


def main():
    if os.path.exists(AUDIO_DIR):
        shutil.rmtree(AUDIO_DIR)
    os.makedirs(AUDIO_DIR, exist_ok=True)

    channels_out = []
    total_tracks = 0
    total_bytes = 0

    for src_name, ch_id, icon, freq, ch_title in CHANNEL_SPECS:
        src_path = os.path.join(SRC_DIR, src_name)
        if not os.path.exists(src_path):
            print(f"WARNING: Missing {src_path}, skipping.")
            continue

        ch_dir = os.path.join(AUDIO_DIR, ch_id)
        os.makedirs(ch_dir, exist_ok=True)

        tracks_out = []
        if os.path.isdir(src_path):
            media_files = [
                unicodedata.normalize("NFC", f)
                for f in os.listdir(src_path)
                if not f.startswith(".") and f.lower().endswith(SUPPORTED_EXTS)
                and os.path.isfile(os.path.join(src_path, f))
            ]
            media_files.sort(key=natural_sort_key)

            for idx, fname in enumerate(media_files, start=1):
                ext = os.path.splitext(fname)[1].lower()
                out_fname = f"{idx:03d}{ext}"
                out_path = os.path.join(ch_dir, out_fname)
                shutil.copy2(os.path.join(src_path, fname), out_path)

                size_bytes = os.path.getsize(out_path)
                total_bytes += size_bytes
                total_tracks += 1
                title = clean_title(fname, strip_leading_num=False)
                tracks_out.append({
                    "id": f"srv_{ch_id}_{idx:03d}",
                    "title": title,
                    "mediaType": "video" if ext == ".mp4" else "audio",
                    "url": f"audio/{ch_id}/{out_fname}",
                    "sizeBytes": size_bytes,
                    "sizeMb": f"{size_bytes / (1024 * 1024):.1f}",
                })
        else:
            entries = []
            with zipfile.ZipFile(src_path, "r") as zf:
                for info in zf.infolist():
                    if info.is_dir():
                        continue
                    fixed_name = fix_zip_filename(info)
                    base = os.path.basename(fixed_name)
                    if "__MACOSX" in fixed_name or base.startswith("."):
                        continue
                    if not base.lower().endswith(SUPPORTED_EXTS):
                        continue
                    entries.append((fixed_name, info))

                entries.sort(key=lambda pair: natural_sort_key(os.path.basename(pair[0])))

                for idx, (fixed_name, info) in enumerate(entries, start=1):
                    ext = os.path.splitext(fixed_name)[1].lower()
                    out_fname = f"{idx:03d}{ext}"
                    out_path = os.path.join(ch_dir, out_fname)
                    with zf.open(info, "r") as src, open(out_path, "wb") as dst:
                        shutil.copyfileobj(src, dst)

                    size_bytes = os.path.getsize(out_path)
                    total_bytes += size_bytes
                    total_tracks += 1
                    title = clean_title(fixed_name)
                    tracks_out.append({
                        "id": f"srv_{ch_id}_{idx:03d}",
                        "title": title,
                        "mediaType": "video" if ext == ".mp4" else "audio",
                        "url": f"audio/{ch_id}/{out_fname}",
                        "sizeBytes": size_bytes,
                        "sizeMb": f"{size_bytes / (1024 * 1024):.1f}",
                    })

        channels_out.append({
            "id": ch_id,
            "icon": icon,
            "freq": freq,
            "name": ch_title,
            "tracks": tracks_out,
        })
        print(f"Channel '{ch_title}' ({ch_id}): {len(tracks_out)} files")
        for t in tracks_out[:4]:
            print(f"   - [{t['mediaType']}] {t['url']} -> {t['title']} ({t['sizeMb']} MB)")

    catalog = {
        "version": 2,
        "totalTracks": total_tracks,
        "totalBytes": total_bytes,
        "totalMb": round(total_bytes / (1024 * 1024), 1),
        "channels": channels_out,
    }
    cat_path = os.path.join(AUDIO_DIR, "catalog.json")
    with open(cat_path, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)

    print(f"\nDONE! {total_tracks} MP3 tracks ({catalog['totalMb']} MB) -> {cat_path}")


if __name__ == "__main__":
    main()
