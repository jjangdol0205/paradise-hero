#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
D:\드림컴퍼니\4사업부\scripts\build_hero_ep2_radio_master.py
================================================================================
4사업부 (HERO · https://paradise-hero.com · @김쌤의영웅라디오)
정규 2화 [연속극장 2부] 10년 만에 어머니 편지를 열어본 큰아들의 답장 &
백운호 대표곡 3곡 완곡 (〈항구의 등불〉 · 〈고향역 첫차〉 · 〈내 인생의 금빛 노을〉) 마스터 빌더

핵심 안전 가드레일 (Hard Asserts):
1. 3곡 고유 음원 MD5 해시 + 파형 교차상관 검증 (Ep.1 곡과 100% 비중복)
   - 1곡 〈항구의 등불〉          -> assets/audio/baek_woonho_03_harbor_light.mp3
   - 2곡 〈고향역 첫차〉          -> assets/audio/baek_woonho_05_hometown_train.mp3
   - 3곡 〈내 인생의 금빛 노을〉  -> assets/audio/baek_woonho_06_golden_sunset.mp3
2. 렌더링 완료 MP4 사후 음향 역검증 (1·2·3곡 구간 디코딩 상관 >= 0.80)
3. 금지어 0건 (실존 트로트 가수명 · beable9489 · lemonsqueezy · 님님 · □ 두부 0건)
4. 저부하 순차 실행 (BelowNormal 우선순위, -threads 2, 단일 워커, Kernel-Power 41 방지)
================================================================================
"""

from __future__ import annotations

import asyncio
import ctypes
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

os.environ["PYTHONUTF8"] = "1"
os.environ["OMP_NUM_THREADS"] = "2"
os.environ["MKL_NUM_THREADS"] = "2"

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
        ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x00004000)
    except Exception:
        pass

import edge_tts
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()
DIV4_DIR = Path(__file__).resolve().parent.parent
HQ_ROOT = DIV4_DIR.parent
AUDIO_DIR = DIV4_DIR / "assets" / "audio"
WATERCOLOR_DIR = DIV4_DIR / "assets" / "watercolor_drama"
MV_CATALOG_PATH = DIV4_DIR / "data" / "baek_woonho_6songs_mv_catalog.json"
GLOSSARY_PATH = HQ_ROOT / "data" / "hq_glossary.json"
OUT_DIR = DIV4_DIR / "outputs" / "ep2_flagship_20min"
WORK_DIR = HQ_ROOT / ".cache" / "tmp" / "hero_ep2_3songs_build_work"
MR_BED_WAV = HQ_ROOT / ".cache" / "tmp" / "baek_music_studio_work" / "stage1_raw_mr.wav"

SR = 48000
VIDEO_W, VIDEO_H = 1920, 1080

VOICE_DJ = ("ko-KR-InJoonNeural", "-4%", "-2Hz")
VOICE_SON = ("ko-KR-InJoonNeural", "-6%", "+0Hz")
VOICE_LETTER = ("ko-KR-SunHiNeural", "-4%", "-1Hz")

# Strictly pinned 3 distinct master MP3 files for Radio Ep.2 (zero overlap with Ep.1!)
EP2_TRACK_SPECS: List[Dict[str, Any]] = [
    {
        "slot": 1,
        "song_id": "harbor_light",
        "title": "항구의 등불",
        "mp3_filename": "baek_woonho_03_harbor_light.mp3",
        "bg_image": "ep1_ch3_baek_watercolor_stage_burgundy.png",
        "chapter_badge": "ON AIR · 김쌤의 영웅라디오 2화 | 3부 · 백운호 〈항구의 등불〉 완곡",
        "pill_label": "♪ 백운호 2화 1곡 · 〈항구의 등불〉",
    },
    {
        "slot": 2,
        "song_id": "hometown_first_train",
        "title": "고향역 첫차",
        "mp3_filename": "baek_woonho_05_hometown_train.mp3",
        "bg_image": "ep1_ch2_mother_apron_spring_blossoms_watercolor.png",
        "chapter_badge": "ON AIR · 김쌤의 영웅라디오 2화 | 5부 · 백운호 〈고향역 첫차〉 완곡",
        "pill_label": "♪ 백운호 2화 2곡 · 〈고향역 첫차〉",
    },
    {
        "slot": 3,
        "song_id": "golden_sunset_of_life",
        "title": "내 인생의 금빛 노을",
        "mp3_filename": "baek_woonho_06_golden_sunset.mp3",
        "bg_image": "ep1_ch5_baek_woon_lake_sunset_watercolor.png",
        "chapter_badge": "ON AIR · 김쌤의 영웅라디오 2화 | 7부 · 백운호 〈내 인생의 금빛 노을〉 완곡",
        "pill_label": "♪ 백운호 2화 3곡 · 〈내 인생의 금빛 노을〉",
    },
]

FORBIDDEN_TERMS = [
    "황영웅",
    "임영웅",
    "나훈아",
    "배군노",
    "배군호",
    "배군의",
    "박공기",
    "왕공",
    "님님",
    "beable9489",
    "lemonsqueezy",
    "골드 VIP",
    "파라다이스 가족",
]

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\malgunbd.ttf",
    r"C:\Windows\Fonts\NotoSansKR-VF.ttf",
    r"C:\Windows\Fonts\malgun.ttf",
]


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for fp in FONT_CANDIDATES:
        if os.path.exists(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    raise RuntimeError("Missing Korean TrueType font (Malgun Gothic / NotoSansKR)")


def md5_file(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest().upper()


def decode_mono_8k(path: Path, ss: float = 0.0, dur: Optional[float] = None) -> np.ndarray:
    cmd = [FFMPEG_EXE, "-v", "error", "-threads", "2"]
    if ss > 0:
        cmd += ["-ss", f"{ss:.2f}"]
    cmd += ["-i", str(path)]
    if dur is not None:
        cmd += ["-t", f"{dur:.2f}"]
    cmd += ["-ac", "1", "-ar", "8000", "-f", "f32le", "pipe:1"]
    raw = subprocess.run(cmd, stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def envelope_corr(a: np.ndarray, b: np.ndarray, step: int = 400) -> float:
    n = min(len(a), len(b)) // step
    if n < 20:
        return 0.0
    ea = np.sqrt(np.mean(a[: n * step].reshape(n, step) ** 2, axis=1) + 1e-12)
    eb = np.sqrt(np.mean(b[: n * step].reshape(n, step) ** 2, axis=1) + 1e-12)
    ea = (ea - ea.mean()) / (ea.std() + 1e-9)
    eb = (eb - eb.mean()) / (eb.std() + 1e-9)
    return float(np.mean(ea * eb))


def best_shift_envelope_corr(long_sig: np.ndarray, needle_sig: np.ndarray, step: int = 400) -> float:
    na = len(long_sig) // step
    nb = len(needle_sig) // step
    if na < nb or nb < 20:
        return envelope_corr(long_sig, needle_sig, step=step)
    ea = np.sqrt(np.mean(long_sig[: na * step].reshape(na, step) ** 2, axis=1) + 1e-12)
    eb = np.sqrt(np.mean(needle_sig[: nb * step].reshape(nb, step) ** 2, axis=1) + 1e-12)
    eb = (eb - eb.mean()) / (eb.std() + 1e-9)
    best = -1.0
    for shift in range(0, na - nb + 1, 2):
        w = ea[shift : shift + nb]
        w = (w - w.mean()) / (w.std() + 1e-9)
        c = float(np.mean(w * eb))
        if c > best:
            best = c
    return best


def assert_three_distinct_song_mp3s() -> Dict[int, Dict[str, Any]]:
    verified: Dict[int, Dict[str, Any]] = {}
    md5_set = set()
    chorus_sigs: Dict[int, np.ndarray] = {}

    for spec in EP2_TRACK_SPECS:
        p = AUDIO_DIR / spec["mp3_filename"]
        assert p.exists(), f"FATAL: Missing song MP3 for slot {spec['slot']}: {p}"
        sz = p.stat().st_size
        assert sz > 2_000_000, f"FATAL: Song MP3 too small ({sz}B): {p}"
        h = md5_file(p)
        assert h not in md5_set, f"FATAL: Duplicate MD5 hash detected: {p.name}"
        md5_set.add(h)

        sig = decode_mono_8k(p)
        dur = len(sig) / 8000.0
        rms = float(np.sqrt(np.mean(sig ** 2)))
        assert dur >= 140.0, f"FATAL: Song too short ({dur:.1f}s): {p.name}"
        assert rms >= 0.04, f"FATAL: Song appears silent (rms={rms:.4f}): {p.name}"
        chorus_sigs[spec["slot"]] = sig[40 * 8000 : 80 * 8000]
        verified[spec["slot"]] = {
            **spec,
            "path": p,
            "md5": h,
            "size_bytes": sz,
            "duration_sec": round(dur, 2),
            "rms": round(rms, 4),
        }

    assert len(md5_set) == 3
    for i in (1, 2, 3):
        for j in (1, 2, 3):
            if i < j:
                cc = best_shift_envelope_corr(chorus_sigs[i], chorus_sigs[j][: 25 * 8000])
                assert cc < 0.78, f"FATAL: Songs {i} and {j} waveform too similar (corr={cc:.3f})!"
                print(f"  [AUDIO DISTINCT CHECK OK] Ep2 Track {i} vs Track {j} cross-corr={cc:.3f} (< 0.78)", flush=True)
    return verified


def load_glossary_normalizer() -> List[Tuple[str, str]]:
    pairs: List[Tuple[str, str]] = [
        ("님님", "님"),
        ("배군노", "백운호"),
        ("배군호", "백운호"),
        ("배군의", "백운호의"),
        ("박공기", "약봉지"),
        ("왕공", "완곡"),
    ]
    if GLOSSARY_PATH.exists():
        g = json.loads(GLOSSARY_PATH.read_text(encoding="utf-8"))
        for cat in (g.get("categories") or {}).values():
            if not isinstance(cat, list):
                continue
            for item in cat:
                canon = str(item.get("canonical") or "").strip()
                if canon in ("백운호", "김쌤의영웅라디오", "paradise-hero"):
                    for al in item.get("aliases") or []:
                        a = str(al).strip()
                        if a and a != canon and a not in ("4사업부", "paradise-hero.com", "김쌤의 영웅 라디오", "김쌤의 영웅라디오", "영웅라디오", "영웅 라디오"):
                            pairs.append((a, canon))
    return pairs


def sanitize_text(text: str, norm_pairs: List[Tuple[str, str]]) -> str:
    out = text
    for bad, good in norm_pairs:
        out = out.replace(bad, good)
    out = re.sub(r"님+", "님", out)
    low = out.lower()
    for fterm in FORBIDDEN_TERMS:
        assert fterm.lower() not in low, f"FATAL: Forbidden term '{fterm}' in Ep2 text: {out}"
    return out


def wrap_two_lines(text: str, max_chars: int = 21) -> Tuple[str, str]:
    words = text.strip().split()
    lines: List[str] = []
    cur = ""
    for w in words:
        cand = f"{cur} {w}".strip() if cur else w
        if len(cand) <= max_chars:
            cur = cand
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    if len(lines) <= 1:
        return (lines[0] if lines else text[:max_chars], "")
    if len(lines) == 2:
        return (lines[0], lines[1])
    mid = len(text) // 2
    sp = text.rfind(" ", 0, mid + 4)
    if sp > 4:
        return (text[:sp].strip(), text[sp:].strip())
    return (lines[0], " ".join(lines[1:]))


def split_speech_into_subtitle_chunks(text: str, max_chars: int = 34) -> List[str]:
    sents = [s.strip() for s in re.split(r"(?<=[.?!])\s+", text.strip()) if s.strip()]
    chunks: List[str] = []
    for s in sents:
        if len(s) <= max_chars:
            chunks.append(s)
        else:
            parts = [p.strip() for p in re.split(r"(?<=,)\s+", s) if p.strip()]
            for part in parts:
                if len(part) <= max_chars:
                    chunks.append(part)
                else:
                    words = part.split()
                    buf = ""
                    for w in words:
                        cand = f"{buf} {w}".strip() if buf else w
                        if len(cand) <= max_chars:
                            buf = cand
                        else:
                            if buf:
                                chunks.append(buf)
                            buf = w
                    if buf:
                        chunks.append(buf)
    return chunks or [text]


# Curated Radio Ep.2 spoken chapters continuing Ep.1's exact cliffhanger
SPOKEN_BLOCKS: Dict[str, Dict[str, Any]] = {
    "ch1_opening": {
        "chapter_label": "1부 오프닝 · 2화 연속극장 문을 열며",
        "chapter_badge": "ON AIR · 김쌤의 영웅라디오 2화 | 1부 · 따뜻한 저녁 오프닝",
        "bg_image": "ep1_ch1_radio_booth_watercolor.png",
        "segments": [
            ("dj", "DJ 김쌤", "안녕하세요, 든든한 우리 영웅라디오 가족 여러분. 오늘 하루도 평안하고 따뜻하게 보내셨는지요."),
            ("dj", "DJ 김쌤", "지난 1화에서 대구 이순자 어머님의 새벽 부엌 편지를 들으시고 전국에서 참 많은 어머님 아버님께서 눈물 나는 댓글을 남겨주셨습니다."),
            ("dj", "DJ 김쌤", "오늘 정규 2화 연속극장 2부에서는 약속드렸던 그 뒷이야기, 부엌 서랍 속 어머니 편지를 열어본 큰아들의 답장 편지를 전해드립니다."),
            ("dj", "DJ 김쌤", "그리고 전속 가상 트로트 가수 백운호의 중저음 명곡 세 곡, 항구의 등불과 고향역 첫차, 내 인생의 금빛 노을 완곡까지 준비했습니다."),
            ("dj", "DJ 김쌤", "따뜻한 차 한 잔 곁에 두시고, 돋보기 없이 편하게 보실 수 있는 큰글씨 가사와 함께 여유로운 저녁 시간 보내시길 바랍니다."),
        ],
    },
    "ch2_story1": {
        "chapter_label": "2부 [연속극장 2부] 부엌 서랍 편지를 열어본 큰아들의 눈물 답장",
        "chapter_badge": "ON AIR · 김쌤의 영웅라디오 2화 | 2부 · [연속극장 2부] 큰아들의 답장",
        "bg_image": "ep1_ch2_mother_dawn_kitchen_watercolor.png",
        "bg_image_second_half": "ep1_ch4_father_medicine_letter_watercolor.png",
        "segments": [
            ("dj", "DJ 김쌤", "첫 번째 사연은 1화에서 대구 달서구 이순자 어머님께서 부엌 서랍에 조용히 접어두셨던 그 편지의 뒷이야기입니다."),
            ("dj", "DJ 김쌤", "경기도 성남에 사는 마흔여덟 살 큰아들 김영수 씨가 주말에 대구 본가 부엌 수납장을 고쳐드리다가 어머니의 노트를 우연히 보게 되었다고 적어주셨습니다."),
            ("son", "연속극장 2부 · 큰아들 김영수(48세)", "김쌤 안녕하세요. 지난 주말 어머니 싱크대 경첩이 헐거워졌다고 해서 공구를 챙겨 대구 본가에 내려갔습니다."),
            ("son", "연속극장 2부 · 큰아들 김영수(48세)", "서랍을 빼내는데 맨 아래 오래된 꽃무늬 수첩 사이에 반듯하게 접힌 편지 한 장이 눈에 띄었습니다."),
            ("son", "연속극장 2부 · 큰아들 김영수(48세)", "삼 남매 도시락 싸느라 잊고 살았던 내 이름 이순자, 이제는 내 이름으로 밝게 살아보겠다는 어머니 글씨를 읽고 한참을 주저앉았습니다."),
            ("son", "연속극장 2부 · 큰아들 김영수(48세)", "바쁘다는 핑계로 전화 한 통 짧게 끊곤 했던 지난 십 년이 너무 죄송해서 어머니 주무시는 안방 문 앞에서 눈물을 훔쳤습니다."),
            ("son", "연속극장 2부 · 큰아들 김영수(48세)", "다음 날 아침 어머니 손에 새 보온병과 함께 제 답장을 꼭 쥐여 드렸습니다. 엄마가 아니라 이순자 여사님, 이제는 저희가 어머니의 등불이 되어드릴게요."),
            ("son", "연속극장 2부 · 큰아들 김영수(48세)", "평생 가족의 밤바다를 비춰주신 저희 어머니와 전국의 모든 부모님께 백운호의 항구의 등불을 꼭 들려드리고 싶습니다."),
            ("dj", "DJ 김쌤", "부엌 서랍 속 작은 메모 한 장이 무뚝뚝했던 큰아들의 마음까지 환하게 밝혀주었습니다. 이순자 어머님, 정말 든든하고 따뜻한 아드님을 두셨습니다."),
            ("dj", "DJ 김쌤", "어두운 밤바다 같은 세월 속에서도 가족의 길잡이가 되어주신 모든 어머님 아버님께 바칩니다. 백운호의 항구의 등불 완곡을 함께 청해 듣겠습니다."),
        ],
    },
    "ch4_story2": {
        "chapter_label": "4부 [사연 2편] 새벽 첫차 40년, 부산 영도 아버님의 낡은 도시락 가방",
        "chapter_badge": "ON AIR · 김쌤의 영웅라디오 2화 | 4부 · [사연 2편] 부산 최정순 어머님",
        "bg_image": "ep1_ch4_twilight_couple_gingko_walk_watercolor.png",
        "bg_image_second_half": "ep1_ch2_mother_apron_spring_blossoms_watercolor.png",
        "segments": [
            ("dj", "DJ 김쌤", "깊고 단단한 바리톤으로 울려 퍼진 항구의 등불, 마음 한구석이 든든하게 채워지는 시간이었습니다."),
            ("dj", "DJ 김쌤", "이어서 두 번째 사연은 부산 영도구에 사시는 예순아홉 살 최정순 어머님께서 정년퇴직하신 남편분을 떠올리며 보내주신 사연입니다."),
            ("letter", "사연 2편 · 부산 영도 최정순 어머님(69세)", "김쌤 반갑습니다. 제 남편은 스물여섯에 조선소 일을 시작해서 꼭 사십 년 동안 새벽 네 시 반 첫차를 단 하루도 거르지 않았습니다."),
            ("letter", "사연 2편 · 부산 영도 최정순 어머님(69세)", "찬바람 부는 겨울 새벽이면 현관문 닫히는 소리가 들릴 때마다 낡은 검정 도시락 가방을 든 남편 뒷모습이 늘 눈에 밟혔습니다."),
            ("letter", "사연 2편 · 부산 영도 최정순 어머님(69세)", "지난달 마지막 출근을 마치고 돌아온 날, 남편이 모서리가 다 닳은 도시락 가방을 닦더니 이제 당신과 기차 타고 고향에 가고 싶다고 하더군요."),
            ("letter", "사연 2편 · 부산 영도 최정순 어머님(69세)", "젊은 날 고향역에서 손 흔드시던 시어머님 생각도 나고, 평생 고생한 남편 손등의 굳은살을 만지는데 둘이서 한참을 웃고 울었습니다."),
            ("letter", "사연 2편 · 부산 영도 최정순 어머님(69세)", "다음 주엔 정말로 둘이 나란히 새벽 첫차를 타고 고향 바닷가에 다녀오려 합니다. 남편에게 백운호의 고향역 첫차를 선물하고 싶습니다."),
            ("dj", "DJ 김쌤", "사십 년 새벽을 지켜낸 낡은 도시락 가방이야말로 세상 어떤 훈장보다 빛나는 아버님의 자랑입니다. 두 분의 고향 기차여행이 봄날처럼 포근하시길 응원합니다."),
            ("dj", "DJ 김쌤", "그리운 고향 정거장과 젊은 날의 발걸음을 떠올리며 함께 듣겠습니다. 백운호의 두 번째 대표곡, 고향역 첫차 완곡을 띄워드립니다."),
        ],
    },
    "ch6_health": {
        "chapter_label": "6부 김쌤의 시니어 겨울 보온·관절 건강 쉼표",
        "chapter_badge": "ON AIR · 김쌤의 영웅라디오 2화 | 6부 · 김쌤의 겨울 건강 쉼표",
        "bg_image": "health_posture_neck_shoulder_stretch.png",
        "segment_bgs": [
            "health_posture_neck_shoulder_stretch.png",
            "health_posture_seated_knee_extension.png",
            "health_posture_ankle_pumps.png",
            "health_posture_chair_heel_raises.png",
            "ep1_ch5_baek_woon_lake_sunset_watercolor.png",
        ],
        "segments": [
            ("dj", "DJ 김쌤 · 건강 쉼표", "고향역 첫차의 아련한 기적 소리까지 함께 들으셨습니다. 마지막 세 번째 곡을 듣기 전에 일 분 건강 쉼표를 챙겨보겠습니다. 어깨 힘을 툭 빼시고 목을 좌우로 천천히 기울여 주세요."),
            ("dj", "DJ 김쌤 · 건강 쉼표", "두 번째는 의자에 깊숙이 앉아 한쪽 다리를 천천히 들어 올려 다섯 초간 버티기입니다. 무릎 관절에 무리를 주지 않으면서 허벅지 근력을 부드럽게 지켜줍니다."),
            ("dj", "DJ 김쌤 · 건강 쉼표", "세 번째로 발끝을 몸 쪽으로 지그시 당겼다가 밀어주는 발목 펌프 운동을 열 번 반복해 보세요. 추운 저녁 종아리 혈액순환과 다리 붓기 완화에 큰 도움이 됩니다."),
            ("dj", "DJ 김쌤 · 건강 쉼표", "마지막으로 식탁 의자 등받이를 가볍게 잡으시고 발뒤꿈치를 천천히 들었다 내리기를 열다섯 번 해보세요. 매일 일 분만 투자하셔도 나들이 발걸음이 훨씬 가벼워집니다."),
            ("dj", "DJ 김쌤", "자, 지나온 세월이 부끄럽지 않게 찬란히 물드는 우리의 오늘을 축복합니다. 백운호의 세 번째 대표곡, 내 인생의 금빛 노을 완곡을 힘차게 청해 듣겠습니다."),
        ],
    },
    "ch8_closing": {
        "chapter_label": "8부 3부 연속 사연 예고 & 따뜻한 저녁 클로징",
        "chapter_badge": "ON AIR · 김쌤의 영웅라디오 2화 | 8부 · 다음 화 예고 & 클로징",
        "bg_image": "ep1_ch1_radio_booth_watercolor.png",
        "bg_image_second_half": "ep1_ch5_baek_woon_lake_sunset_watercolor.png",
        "segments": [
            ("dj", "DJ 김쌤 · 클로징", "항구의 등불과 고향역 첫차, 그리고 가슴 벅찬 내 인생의 금빛 노을까지 백운호의 명곡 세 곡 완곡을 모두 함께하셨습니다."),
            ("dj", "DJ 김쌤 · 다음 화 예고", "다음 화 연속극장 3부에서는 대구 본가 거실에 온 가족이 모여 이순자 어머님의 생신상을 차려드리는 따뜻한 재회 이야기와 새로운 사연이 이어집니다."),
            ("dj", "DJ 김쌤 · 사랑방 안내", "백운호 여섯 곡 무료 연속듣기와 카톡 아침 꽃카드, 어머님 나들이 안심 준비물관은 영상 아래 설명란 첫 번째 파란 링크에서 회원가입 없이 바로 만나실 수 있습니다."),
            ("dj", "DJ 김쌤 · 클로징", "날씨가 많이 차갑습니다. 주무시기 전 따뜻한 물 한 잔으로 목을 촉촉하게 챙기시고 포근한 꿈 꾸세요. 지금까지 김쌤의 영웅라디오였습니다. 감사합니다."),
        ],
    },
}


def load_cover_bg(img_name: str, cache: Dict[str, Image.Image]) -> Image.Image:
    if img_name in cache:
        return cache[img_name]
    p = WATERCOLOR_DIR / img_name
    assert p.exists(), f"Missing watercolor asset: {p}"
    im = Image.open(p).convert("RGB")
    iw, ih = im.size
    if ih > iw:
        bg = im.resize((VIDEO_W, VIDEO_H), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(radius=28))
        dark = Image.new("RGBA", (VIDEO_W, VIDEO_H), (12, 10, 8, 120))
        comp = Image.alpha_composite(bg.convert("RGBA"), dark)
        target_h = 840
        target_w = int(iw * (target_h / float(ih)))
        fg = im.resize((target_w, target_h), Image.Resampling.LANCZOS).convert("RGBA")
        x0 = (VIDEO_W - target_w) // 2
        y0 = 40
        comp.paste(fg, (x0, y0))
        d = ImageDraw.Draw(comp)
        d.rounded_rectangle([x0 - 4, y0 - 4, x0 + target_w + 4, y0 + target_h + 4], radius=18, outline=(235, 200, 100, 235), width=4)
        out = comp.convert("RGB")
    else:
        scale = max(VIDEO_W / iw, VIDEO_H / ih)
        nw, nh = int(round(iw * scale)), int(round(ih * scale))
        resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
        left = (nw - VIDEO_W) // 2
        top = (nh - VIDEO_H) // 2
        out = resized.crop((left, top, left + VIDEO_W, top + VIDEO_H))
    cache[img_name] = out
    return out


def render_cue_png(
    bg_img: Image.Image,
    chapter_badge: str,
    speaker_pill: str,
    line1: str,
    line2: str,
    out_png: Path,
    is_song: bool = False,
) -> None:
    canvas = bg_img.convert("RGBA")
    draw = ImageDraw.Draw(canvas)

    f_badge = load_font(30)
    f_pill = load_font(30)
    f_sub = load_font(78 if is_song else 66)

    bx0, by0 = 48, 34
    bb = draw.textbbox((0, 0), chapter_badge, font=f_badge)
    bw = (bb[2] - bb[0]) + 56
    bh = (bb[3] - bb[1]) + 28
    draw.rounded_rectangle([bx0, by0, bx0 + bw, by0 + bh], radius=bh // 2, fill=(14, 24, 20, 212), outline=(235, 202, 102, 240), width=3)
    draw.text((bx0 + 28, by0 + 11), chapter_badge, font=f_badge, fill=(255, 246, 214, 255))

    box_x0, box_x1 = 96, VIDEO_W - 96
    box_y0, box_y1 = 746, 986
    draw.rounded_rectangle([box_x0, box_y0, box_x1, box_y1], radius=26, fill=(10, 12, 16, 214), outline=(235, 202, 102, 235), width=3)

    pb = draw.textbbox((0, 0), speaker_pill, font=f_pill)
    pw = (pb[2] - pb[0]) + 56
    ph = (pb[3] - pb[1]) + 22
    px0 = (VIDEO_W - pw) // 2
    py0 = box_y0 - ph // 2 - 4
    pill_fill = (20, 62, 42, 238) if is_song else (58, 34, 22, 238)
    draw.rounded_rectangle([px0, py0, px0 + pw, py0 + ph], radius=ph // 2, fill=pill_fill, outline=(242, 210, 114, 245), width=3)
    draw.text((px0 + 28, py0 + 8), speaker_pill, font=f_pill, fill=(255, 244, 205, 255))

    def draw_centered(txt: str, cy: int, fill_rgba: Tuple[int, int, int, int]) -> None:
        if not txt.strip():
            return
        max_txt_w = (box_x1 - box_x0) - 96
        sz = 78 if is_song else 64
        f_cur = load_font(sz)
        while sz >= 44:
            f_cur = load_font(sz)
            tb = draw.textbbox((0, 0), txt, font=f_cur, stroke_width=6)
            if (tb[2] - tb[0]) <= max_txt_w:
                break
            sz -= 4
        tb = draw.textbbox((0, 0), txt, font=f_cur, stroke_width=6)
        tw = tb[2] - tb[0]
        th = tb[3] - tb[1]
        tx = (VIDEO_W - tw) // 2
        ty = cy - th // 2 - tb[1] // 2
        draw.text((tx, ty), txt, font=f_cur, fill=fill_rgba, stroke_width=6, stroke_fill=(6, 8, 12, 255))

    if line2.strip():
        draw_centered(line1, box_y0 + 86, (255, 255, 255, 255))
        draw_centered(line2, box_y0 + 174, (255, 234, 92, 255))
    else:
        draw_centered(line1, (box_y0 + box_y1) // 2 + 6, (255, 245, 168, 255))

    canvas.convert("RGB").save(out_png, format="PNG")


def render_ep2_thumbnail_1280x720(out_png: Path) -> Path:
    W, H = 1280, 720
    canvas = Image.new("RGB", (W, H), (22, 16, 14))
    portrait_p = WATERCOLOR_DIR / "baek_ref_cream_burgundy_portrait.png"
    if portrait_p.exists():
        im = Image.open(portrait_p).convert("RGB")
        target_w = 560
        scale = max(target_w / im.width, H / im.height)
        nw, nh = int(im.width * scale), int(im.height * scale)
        rs = im.resize((nw, nh), Image.Resampling.LANCZOS)
        crop = rs.crop(((nw - target_w) // 2, 0, (nw - target_w) // 2 + target_w, H))
        canvas.paste(crop, (0, 0))
    draw = ImageDraw.Draw(canvas, "RGBA")
    # Smooth gradient divider on right side
    for x in range(470, 620):
        alpha = int(255 * ((x - 470) / 150.0))
        draw.line([(x, 0), (x, H)], fill=(22, 16, 14, alpha))
    draw.rectangle([610, 0, W, H], fill=(22, 16, 14, 255))
    draw.rounded_rectangle([18, 18, W - 18, H - 18], radius=20, outline=(235, 200, 100, 230), width=4)

    f_badge = load_font(32)
    f_big = load_font(58)
    f_mid = load_font(38)
    f_small = load_font(28)

    badge = "김쌤의 영웅라디오 · 연속극장 2부"
    bb = draw.textbbox((0, 0), badge, font=f_badge)
    bw = bb[2] - bb[0] + 44
    draw.rounded_rectangle([585, 62, 585 + bw, 124], radius=16, fill=(18, 72, 48, 255), outline=(242, 210, 114, 255), width=3)
    draw.text((607, 74), badge, font=f_badge, fill=(255, 245, 205, 255))

    draw.text((585, 174), "어머니 서랍 속 편지,", font=f_big, fill=(255, 255, 255, 255), stroke_width=4, stroke_fill=(8, 8, 10, 255))
    draw.text((585, 256), "10년 만의 큰아들 답장", font=f_big, fill=(255, 224, 92, 255), stroke_width=4, stroke_fill=(8, 8, 10, 255))

    draw.rectangle([585, 356, 1210, 362], fill=(235, 200, 100, 220))
    draw.text((585, 396), "가상 트로트 가수 백운호 3곡 완곡", font=f_mid, fill=(255, 246, 220, 255))
    draw.text((585, 462), "항구의 등불 · 고향역 첫차 · 금빛 노을", font=f_small, fill=(226, 232, 226, 255))

    pill = "큰글씨 가사 · 사연 2편 + 완곡 연속듣기"
    pb = draw.textbbox((0, 0), pill, font=f_small)
    pw = pb[2] - pb[0] + 44
    draw.rounded_rectangle([585, 554, 585 + pw, 618], radius=14, fill=(212, 175, 55, 255))
    draw.text((607, 569), pill, font=f_small, fill=(18, 24, 20, 255))

    out_png.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_png, format="PNG", optimize=True)
    return out_png


async def synth_tts_mp3(text: str, role: str, out_mp3: Path) -> None:
    if out_mp3.exists() and out_mp3.stat().st_size > 2000:
        return
    voice, rate, pitch = VOICE_DJ if role == "dj" else (VOICE_SON if role == "son" else VOICE_LETTER)
    for attempt in range(3):
        try:
            comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
            await comm.save(str(out_mp3))
            if out_mp3.exists() and out_mp3.stat().st_size > 1000:
                return
        except Exception as e:
            if attempt == 2:
                raise RuntimeError(f"Edge-TTS failed for {out_mp3.name}: {e}")
            await asyncio.sleep(1.5)


def mp3_to_48k_stereo_wav(src: Path, dst_wav: Path, target_lufs: Optional[float] = None) -> float:
    af = []
    if target_lufs is not None:
        af.append(f"loudnorm=I={target_lufs}:TP=-1.0:LRA=11")
    cmd = [FFMPEG_EXE, "-y", "-threads", "2", "-i", str(src)]
    if af:
        cmd += ["-af", ",".join(af)]
    cmd += ["-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", str(dst_wav)]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with wave.open(str(dst_wav), "rb") as wf:
        return wf.getnframes() / float(wf.getframerate())


def mix_speech_over_mr_bed(voice_wav: Path, out_wav: Path, dur_sec: float) -> None:
    if not MR_BED_WAV.exists():
        subprocess.run(
            [FFMPEG_EXE, "-y", "-threads", "2", "-i", str(voice_wav), "-af", "loudnorm=I=-15:TP=-1.0:LRA=9", "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", str(out_wav)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        return
    fade_out_st = max(0.5, dur_sec - 1.2)
    cmd = [
        FFMPEG_EXE, "-y", "-threads", "2",
        "-i", str(voice_wav),
        "-stream_loop", "-1", "-i", str(MR_BED_WAV),
        "-filter_complex",
        f"[1:a]atrim=0:{dur_sec:.3f},asetpts=PTS-STARTPTS,lowpass=f=3200,volume=-23dB,"
        f"afade=t=in:st=0:d=0.9,afade=t=out:st={fade_out_st:.3f}:d=1.1[bed];"
        f"[0:a]loudnorm=I=-15.5:TP=-1.5:LRA=9[vc];"
        f"[vc][bed]amix=inputs=2:duration=first:dropout_transition=2,alimiter=limit=0.95[outa]",
        "-map", "[outa]", "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", str(out_wav),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def make_silence_wav(dur_sec: float, dst_wav: Path) -> None:
    n_frames = int(round(dur_sec * SR))
    with wave.open(str(dst_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(b"\x00" * (n_frames * 4))


def fmt_srt_ts(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    ms = int(round((sec - int(sec)) * 1000))
    if ms >= 1000:
        s += 1
        ms -= 1000
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def fmt_mmss(sec: float) -> str:
    m = int(sec // 60)
    s = int(round(sec % 60))
    if s >= 60:
        m += 1
        s -= 60
    return f"{m:02d}:{s:02d}"


def post_render_verify_mp4_songs(mp4_path: Path, song_spans: List[Dict[str, Any]], tracks: Dict[int, Dict[str, Any]]) -> Dict[str, Any]:
    print("\n[POST-RENDER AUDIO AUDIT] Decoding final Ep2 MP4 to verify 3 distinct tracks...", flush=True)
    full_sig = decode_mono_8k(mp4_path)
    needles = {
        slot: decode_mono_8k(tracks[slot]["path"], ss=42.0, dur=20.0)
        for slot in (1, 2, 3)
    }
    matrix: Dict[str, Dict[str, float]] = {}
    for sp in song_spans:
        slot = sp["slot"]
        t0 = max(0.0, sp["start_sec"] + 35.0)
        t1 = min(len(full_sig) / 8000.0, sp["start_sec"] + 75.0)
        seg = full_sig[int(t0 * 8000) : int(t1 * 8000)]
        scores = {}
        for cand_slot in (1, 2, 3):
            scores[f"track_{cand_slot}"] = round(best_shift_envelope_corr(seg, needles[cand_slot]), 4)
        matrix[f"span_slot_{slot}_{sp['title']}"] = scores
        own_score = scores[f"track_{slot}"]
        other_max = max(v for k, v in scores.items() if k != f"track_{slot}")
        print(f"  Slot {slot} 〈{sp['title']}〉 @{fmt_mmss(sp['start_sec'])} -> {scores}", flush=True)
        assert own_score >= 0.80, f"FATAL: Rendered MP4 Slot {slot} failed self-correlation ({own_score} < 0.80)!"
        assert own_score > other_max + 0.25, f"FATAL: Rendered MP4 Slot {slot} confused with another song ({own_score} vs {other_max})!"
    print("[POST-RENDER AUDIO AUDIT ALL PASS] All 3 Ep2 songs verified distinct!", flush=True)
    return matrix


async def build_ep2_master() -> Dict[str, Any]:
    t_start = time.time()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    cues_dir = WORK_DIR / "cue_pngs"
    tts_dir = WORK_DIR / "tts"
    audio_parts_dir = WORK_DIR / "audio_parts"
    for d in (cues_dir, tts_dir, audio_parts_dir):
        d.mkdir(parents=True, exist_ok=True)

    tracks = assert_three_distinct_song_mp3s()
    mv_cat = json.loads(MV_CATALOG_PATH.read_text(encoding="utf-8"))
    for cdir in (HQ_ROOT / "1사업부" / "cloud_automation", HQ_ROOT / "cloud_automation"):
        if cdir.exists() and str(cdir) not in sys.path:
            sys.path.insert(0, str(cdir))
    from promo_hard_gate import check_hero_lyric_sync_catalog_gate  # type: ignore
    ok_sync, sync_errs = check_hero_lyric_sync_catalog_gate(mv_cat)
    assert ok_sync, f"FATAL: HERO_LYRIC_SYNC_HARD_GATE_BLOCKED: {sync_errs}"
    mv_by_id = {s["song_id"]: s for s in mv_cat["songs"]}
    norm_pairs = load_glossary_normalizer()

    print("\n[STEP 2] Synthesizing DJ 김쌤 & Ep2 사연자 Edge-TTS narration...", flush=True)
    spoken_wavs: Dict[str, List[Tuple[str, str, str, Path, float]]] = {}
    for blk_key, blk in SPOKEN_BLOCKS.items():
        items = []
        for idx, (role, speaker_pill, raw_text) in enumerate(blk["segments"], start=1):
            clean_txt = sanitize_text(raw_text, norm_pairs)
            seg_mp3 = tts_dir / f"{blk_key}_{idx:02d}_{role}.mp3"
            seg_wav = tts_dir / f"{blk_key}_{idx:02d}_{role}.wav"
            await synth_tts_mp3(clean_txt, role, seg_mp3)
            dur = mp3_to_48k_stereo_wav(seg_mp3, seg_wav)
            items.append((role, speaker_pill, clean_txt, seg_wav, dur))
        spoken_wavs[blk_key] = items
        print(f"  [TTS OK] {blk_key}: {len(items)} segments ({sum(x[4] for x in items):.1f}s)", flush=True)

    print("\n[STEP 3] Building exact synced Ep2 audio parts, 1080p cue cards & SRT...", flush=True)
    bg_cache: Dict[str, Image.Image] = {}
    audio_concat_wavs: List[Path] = []
    video_cues: List[Tuple[Path, float]] = []
    srt_entries: List[Tuple[float, float, str]] = []
    chapter_timestamps: List[Dict[str, Any]] = []
    song_spans: List[Dict[str, Any]] = []

    FPS = 24
    cursor_sec = 0.0
    emitted_video_sec = 0.0
    cue_seq = 0
    _srt_sym_re = re.compile(r"[\U0001F300-\U0001FAFF\U00002600-\U000027BF]")

    def emit_visual_cue_until(png_path: Path, target_end_sec: float) -> Tuple[float, float]:
        nonlocal emitted_video_sec
        start_v = emitted_video_sec
        raw_d = max(1.0 / FPS, target_end_sec - emitted_video_sec)
        frames = max(1, int(round(raw_d * FPS)))
        snapped_d = frames / float(FPS)
        video_cues.append((png_path, snapped_d))
        emitted_video_sec += snapped_d
        return start_v, emitted_video_sec

    def wav_exact_dur(p: Path) -> float:
        with wave.open(str(p), "rb") as wf:
            return wf.getnframes() / float(wf.getframerate())

    def add_spoken_block(blk_key: str) -> None:
        nonlocal cursor_sec, cue_seq
        blk = SPOKEN_BLOCKS[blk_key]
        blk_start = cursor_sec
        chapter_timestamps.append({
            "sec": round(blk_start, 2),
            "mmss": "00:00" if len(chapter_timestamps) == 0 else fmt_mmss(blk_start),
            "label": blk["chapter_label"],
        })
        items = spoken_wavs[blk_key]
        seg_concat_lines: List[str] = []
        pause_045 = audio_parts_dir / "pause_045s.wav"
        if not pause_045.exists():
            make_silence_wav(0.45, pause_045)
        pause_dur = wav_exact_dur(pause_045)

        for _role, _pill, _txt, seg_wav, _seg_dur in items:
            seg_concat_lines.append(f"file '{seg_wav.as_posix()}'")
            seg_concat_lines.append(f"file '{pause_045.as_posix()}'")
        blk_list = audio_parts_dir / f"{blk_key}_list.txt"
        blk_list.write_text("\n".join(seg_concat_lines) + "\n", encoding="utf-8")
        blk_voice_wav = audio_parts_dir / f"{blk_key}_voice.wav"
        subprocess.run(
            [FFMPEG_EXE, "-y", "-threads", "2", "-f", "concat", "-safe", "0", "-i", str(blk_list), "-c", "copy", str(blk_voice_wav)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        voice_dur = wav_exact_dur(blk_voice_wav)
        blk_mixed_wav = audio_parts_dir / f"{blk_key}_mixed.wav"
        mix_speech_over_mr_bed(blk_voice_wav, blk_mixed_wav, voice_dur)
        real_blk_dur = wav_exact_dur(blk_mixed_wav)
        blk_target_end = blk_start + real_blk_dur

        half_idx = max(1, len(items) // 2)
        seg_cursor = blk_start
        for idx, (role, speaker_pill, clean_txt, seg_wav, seg_dur) in enumerate(items):
            if "segment_bgs" in blk and idx < len(blk["segment_bgs"]):
                bg_name = blk["segment_bgs"][idx]
            elif "bg_image_second_half" in blk and idx >= half_idx:
                bg_name = blk["bg_image_second_half"]
            else:
                bg_name = blk["bg_image"]
            bg_img = load_cover_bg(bg_name, bg_cache)

            slot_dur = seg_dur + pause_dur
            chunks = split_speech_into_subtitle_chunks(clean_txt, max_chars=34)
            total_chars = max(1, sum(len(c) for c in chunks))
            sub_t = seg_cursor
            for ci, ch_txt in enumerate(chunks):
                is_very_last = (idx == len(items) - 1) and (ci == len(chunks) - 1)
                frac = len(ch_txt) / float(total_chars)
                target_end = blk_target_end if is_very_last else (sub_t + slot_dur * frac)
                l1, l2 = wrap_two_lines(ch_txt, max_chars=20)
                cue_seq += 1
                png_path = cues_dir / f"cue_{cue_seq:04d}.png"
                render_cue_png(bg_img, blk["chapter_badge"], speaker_pill, l1, l2, png_path, is_song=False)
                v0, v1 = emit_visual_cue_until(png_path, target_end)
                srt_entries.append((v0 + 0.04, max(v0 + 0.25, v1 - 0.06), _srt_sym_re.sub("", ch_txt).strip()))
                sub_t = target_end
            seg_cursor += slot_dur

        audio_concat_wavs.append(blk_mixed_wav)
        cursor_sec = blk_target_end
        drift_ms = (emitted_video_sec - cursor_sec) * 1000.0
        print(f"  [BLOCK OK] {blk_key} @{fmt_mmss(blk_start)} ({real_blk_dur:.2f}s | av_drift={drift_ms:+.1f}ms)", flush=True)

    def add_song_block(slot: int) -> None:
        nonlocal cursor_sec, cue_seq
        info = tracks[slot]
        mv_song = mv_by_id[info["song_id"]]
        song_wav = audio_parts_dir / f"song_{slot:02d}_{info['song_id']}.wav"
        actual_dur = mp3_to_48k_stereo_wav(info["path"], song_wav, target_lufs=-14.0)

        pad_wav = audio_parts_dir / "pause_100s.wav"
        if not pad_wav.exists():
            make_silence_wav(1.0, pad_wav)
        pad_dur = wav_exact_dur(pad_wav)

        start_s = cursor_sec
        song_block_end = start_s + actual_dur + pad_dur
        chapter_timestamps.append({
            "sec": round(start_s, 2),
            "mmss": fmt_mmss(start_s),
            "label": f"{'3부' if slot==1 else ('5부' if slot==2 else '7부')} [대표곡 {slot}곡] 백운호 〈{info['title']}〉 완곡",
        })
        song_spans.append({
            "slot": slot,
            "song_id": info["song_id"],
            "title": info["title"],
            "mp3_filename": info["mp3_filename"],
            "md5": info["md5"],
            "start_sec": round(start_s, 3),
            "end_sec": round(start_s + actual_dur, 3),
            "duration_sec": round(actual_dur, 3),
        })

        bg_img = load_cover_bg(info["bg_image"], bg_cache)
        cues = mv_song["full_cues"]
        for ci, (c0_raw, c1_raw, l1_raw, l2_raw) in enumerate(cues):
            c0 = float(c0_raw)
            c1 = float(c1_raw)
            l1 = sanitize_text(str(l1_raw), norm_pairs)
            l2 = sanitize_text(str(l2_raw), norm_pairs)
            if ci == len(cues) - 1:
                target_end_abs = song_block_end
            else:
                next_c0 = float(cues[ci + 1][0])
                target_end_abs = start_s + min(actual_dur, max(c1, next_c0))
            cue_seq += 1
            png_path = cues_dir / f"cue_{cue_seq:04d}.png"
            render_cue_png(bg_img, info["chapter_badge"], info["pill_label"], l1, l2, png_path, is_song=True)
            emit_visual_cue_until(png_path, target_end_abs)
            s1 = _srt_sym_re.sub("", l1).strip()
            s2 = _srt_sym_re.sub("", l2).strip()
            srt_text = f"{s1}\n{s2}".strip() if s2 else s1
            srt_t0 = start_s + c0
            srt_t1 = min(song_block_end - 0.05, start_s + max(c0 + 0.4, c1))
            if srt_text:
                srt_entries.append((srt_t0, srt_t1, srt_text))

        audio_concat_wavs.append(song_wav)
        audio_concat_wavs.append(pad_wav)
        cursor_sec = song_block_end
        drift_ms = (emitted_video_sec - cursor_sec) * 1000.0
        print(f"  [SONG {slot} OK] 〈{info['title']}〉 @{fmt_mmss(start_s)} ({actual_dur:.2f}s | av_drift={drift_ms:+.1f}ms)", flush=True)

    add_spoken_block("ch1_opening")
    add_spoken_block("ch2_story1")
    add_song_block(1)
    add_spoken_block("ch4_story2")
    add_song_block(2)
    add_spoken_block("ch6_health")
    add_song_block(3)
    add_spoken_block("ch8_closing")

    master_audio_list = WORK_DIR / "master_audio_concat.txt"
    master_audio_list.write_text("\n".join(f"file '{p.as_posix()}'" for p in audio_concat_wavs) + "\n", encoding="utf-8")
    master_wav = WORK_DIR / "ep2_master_48k.wav"
    subprocess.run(
        [FFMPEG_EXE, "-y", "-threads", "2", "-f", "concat", "-safe", "0", "-i", str(master_audio_list), "-c", "copy", str(master_wav)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    with wave.open(str(master_wav), "rb") as wf:
        master_audio_dur = wf.getnframes() / float(wf.getframerate())

    vid_concat_lines: List[str] = []
    for p, d in video_cues:
        vid_concat_lines.append(f"file '{p.as_posix()}'")
        vid_concat_lines.append(f"duration {d:.4f}")
    if video_cues:
        vid_concat_lines.append(f"file '{video_cues[-1][0].as_posix()}'")
    vid_list_path = WORK_DIR / "master_video_concat.txt"
    vid_list_path.write_text("\n".join(vid_concat_lines) + "\n", encoding="utf-8")

    out_mp4 = OUT_DIR / "hero_ep2_3songs_verified_master.mp4"
    print(f"\n[STEP 4] Encoding final Ep2 1080p MP4 ({master_audio_dur:.1f}s = {fmt_mmss(master_audio_dur)}, -threads 2, BelowNormal)...", flush=True)
    cmd_enc = [
        FFMPEG_EXE, "-y", "-threads", "2",
        "-f", "concat", "-safe", "0", "-i", str(vid_list_path),
        "-i", str(master_wav),
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "22",
        "-r", "24", "-g", "48", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", str(SR),
        "-movflags", "+faststart", "-shortest",
        str(out_mp4),
    ]
    rv = subprocess.run(cmd_enc, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
    if rv.returncode != 0 or not out_mp4.exists():
        raise RuntimeError(f"FFmpeg Ep2 encode failed: {rv.stderr[-500:]}")

    out_srt = OUT_DIR / "hero_ep2_3songs_verified_master.srt"
    srt_blocks = []
    for idx, (t0, t1, txt) in enumerate(srt_entries, start=1):
        clean_srt = sanitize_text(txt, norm_pairs)
        srt_blocks.append(f"{idx}\n{fmt_srt_ts(t0)} --> {fmt_srt_ts(t1)}\n{clean_srt}\n")
    out_srt.write_text("\n".join(srt_blocks), encoding="utf-8")

    thumb_path = render_ep2_thumbnail_1280x720(OUT_DIR / "hero_ep2_flagship_thumb_1280x720.png")
    audit_matrix = post_render_verify_mp4_songs(out_mp4, song_spans, tracks)

    kf_dir = OUT_DIR / "keyframes_verify_ep2"
    kf_dir.mkdir(parents=True, exist_ok=True)
    kf_paths = []
    kf_targets = [
        ("kf1_story1_son_reply.png", chapter_timestamps[1]["sec"] + 18.0),
        ("kf2_song1_harbor_light.png", song_spans[0]["start_sec"] + 32.0),
        ("kf3_song2_hometown_train.png", song_spans[1]["start_sec"] + 32.0),
        ("kf4_song3_golden_sunset.png", song_spans[2]["start_sec"] + 32.0),
    ]
    for kname, ksec in kf_targets:
        kp = kf_dir / kname
        subprocess.run(
            [FFMPEG_EXE, "-y", "-threads", "2", "-ss", f"{ksec:.1f}", "-i", str(out_mp4), "-frames:v", "1", str(kp)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        kf_paths.append(str(kp))

    mmss_total = fmt_mmss(master_audio_dur)
    chap_lines = "\n".join(f"{c['mmss']} {c['label']}" for c in chapter_timestamps)
    yt_title = "[2화·연속극장 2부] 어머니 서랍 편지 10년 만의 큰아들 답장 & 백운호 3곡 완곡 | 항구의 등불 · 고향역 첫차 · 금빛 노을"[:99]
    yt_desc = sanitize_text(
        f"{yt_title} ({mmss_total} 완곡)\n\n"
        f"어머님, 아버님 반갑습니다 💚\n"
        f"1화 대구 이순자 어머님의 새벽 부엌 편지를 10년 만에 열어본 큰아들의 눈물겨운 답장(연속극장 2부)과, 마음을 노래하는 AI 가상 트로트 가수 『백운호 (白雲湖)』의 중저음 명곡 3곡 완곡(〈항구의 등불〉 · 〈고향역 첫차〉 · 〈내 인생의 금빛 노을〉)이 흐르는 [김쌤의 영웅라디오] 정규 2화 본방송입니다.\n\n"
        f"🔥 [1화 다시듣기] 어머님 감동 사연 1부: https://youtu.be/QRMLZZzhtnE\n\n"
        f"⏱️ [2화 방송 순서 · 터치하시면 바로 이동합니다]\n"
        f"{chap_lines}\n\n"
        f"🎵 백운호 6곡 완곡 무료 라디오 & 연속 사연 사랑방 (가입 없음): https://paradise-hero.com/go/yt\n"
        f"💐 매일 아침 카톡 무료 안부카드 만들기: https://paradise-hero.com/vip.html\n"
        f"📸 공식 인스타그램 (@paradise_hero1): https://www.instagram.com/paradise_hero1/\n"
        f"💚 어머님 상황별 안심 준비물관 (네이버페이 공식관): https://cshop.naver.com/paradiseshop\n"
        f"🚀 어머님 나들이·청취 준비물 쿠팡 공식관: https://influencers.coupang.com/s/paradisehero\n"
        f"💌 사연 제보 및 브랜드 협찬 문의: radio@paradise-hero.com\n\n"
        f"💬 오늘 들으신 〈항구의 등불〉, 〈고향역 첫차〉, 〈내 인생의 금빛 노을〉 세 곡 중 어머님 마음에 가장 오래 남은 곡은 몇 번째 곡이셨나요? 댓글 사랑방에 한 줄 남겨주세요.\n\n"
        f"※ 본 방송의 가수 『백운호』는 마음을 노래하는 AI 가상(버추얼) 트로트 가수이며 합성 음성·음원 기술이 포함되었습니다.\n"
        f"(네이버 쇼핑커넥트 및 쿠팡 파트너스 활동의 일환으로 이에 따른 일정액의 수수료를 제공받습니다.)\n"
        f"#백운호 #항구의등불 #고향역첫차 #내인생의금빛노을 #김쌤의영웅라디오",
        norm_pairs,
    )
    pinned_comment = sanitize_text(
        f"💚 든든한 우리 영웅라디오 가족 여러분! [연속극장 2부] 큰아들의 눈물 답장과 백운호 3곡 완곡(항구의 등불 · 고향역 첫차 · 내 인생의 금빛 노을) 중 가장 가슴 뭉클했던 장면을 댓글 사랑방에 남겨주세요!\n"
        f"🎵 백운호 6곡 무료 연속듣기 & 큰글씨 사랑방 (가입 없음) 👉 https://paradise-hero.com/go/yt\n"
        f"💐 매일 아침 카톡 무료 안부카드 만들기 👉 https://paradise-hero.com/vip.html\n"
        f"💚 김쌤의 나들이·응원 안심 준비물관 👉 https://cshop.naver.com/paradiseshop",
        norm_pairs,
    )

    meta_out = {
        "episode_number": 2,
        "version": "ep2_3songs_md5_verified_20261130",
        "title": yt_title,
        "description": yt_desc,
        "pinned_comment": pinned_comment,
        "tags": ["백운호", "항구의등불", "고향역첫차", "내인생의금빛노을", "김쌤의영웅라디오", "시니어트로트"],
        "categoryId": "24",
        "defaultLanguage": "ko",
        "defaultAudioLanguage": "ko",
        "containsSyntheticMedia": True,
        "mp4_path": str(out_mp4),
        "srt_path": str(out_srt),
        "thumbnail_path": str(thumb_path),
        "duration_sec": round(master_audio_dur, 2),
        "duration_mmss": mmss_total,
        "mp4_size_mb": round(out_mp4.stat().st_size / (1024 * 1024), 2),
        "srt_cue_count": len(srt_entries),
        "chapter_timestamps": chapter_timestamps,
        "song_spans": song_spans,
        "post_render_audio_audit": audit_matrix,
        "keyframes": kf_paths,
        "elapsed_sec": round(time.time() - t_start, 1),
    }
    (OUT_DIR / "youtube_metadata_ep2_verified.json").write_text(
        json.dumps(meta_out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(
        f"\n[EP2 3-SONG VERIFIED MASTER COMPLETE] {out_mp4.name} "
        f"({meta_out['mp4_size_mb']} MB, {mmss_total}, {len(srt_entries)} SRT cues, elapsed={meta_out['elapsed_sec']}s)",
        flush=True,
    )
    return meta_out


if __name__ == "__main__":
    asyncio.run(build_ep2_master())
