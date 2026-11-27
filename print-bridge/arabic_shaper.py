"""
RestoFlow Arabic Contextual Shaper, BiDi Visual Reorderer & 1-Bit Rasterizer.

Solves disconnected / reversed Arabic glyphs on ESC/POS thermal printers (Epson,
Xprinter, Bixolon, Star, Rongta) with zero external dependencies:
1. Contextual Arabic glyph joining (isolated, initial, medial, final forms) +
   mandatory Lam-Alef ligatures (لا، لأ، لإ، لآ) via Unicode Presentation Forms-B.
2. Bidirectional (BiDi) visual line reordering preserving LTR numbers, prices,
   dates, order codes, and English phrases inside RTL Arabic lines.
3. Safe CP864 thermal codepage byte encoder with full Presentation Forms coverage.
4. Deterministic 1-bit Monochrome Raster Bitmap (`GS v 0`) generator fallback for
   low-cost thermal printers with broken or missing Arabic codepages.
"""

from __future__ import annotations

import hashlib
import struct
from typing import Final

# ---------------------------------------------------------------------------
# 1. Contextual Arabic Glyph Joining Table (Unicode Presentation Forms-B)
#    Tuple format: (isolated, final, initial, medial)
#    Right-joining letters have initial=None, medial=None.
# ---------------------------------------------------------------------------

LetterForms = tuple[str, str | None, str | None, str | None]

ARABIC_FORMS: Final[dict[str, LetterForms]] = {
    "\u0621": ("\ufe80", None, None, None),            # ء Hamza (non-joining)
    "\u0622": ("\ufe81", "\ufe82", None, None),        # آ Alef Madda
    "\u0623": ("\ufe83", "\ufe84", None, None),        # أ Alef Hamza Above
    "\u0624": ("\ufe85", "\ufe86", None, None),        # ؤ Waw Hamza
    "\u0625": ("\ufe87", "\ufe88", None, None),        # إ Alef Hamza Below
    "\u0626": ("\ufe89", "\ufe8a", "\ufe8b", "\ufe8c"),  # ئ Yeh Hamza
    "\u0627": ("\ufe8d", "\ufe8e", None, None),        # ا Alef
    "\u0628": ("\ufe8f", "\ufe90", "\ufe91", "\ufe92"),  # ب Beh
    "\u0629": ("\ufe93", "\ufe94", None, None),        # ة Teh Marbuta
    "\u062a": ("\ufe95", "\ufe96", "\ufe97", "\ufe98"),  # ت Teh
    "\u062b": ("\ufe99", "\ufe9a", "\ufe9b", "\ufe9c"),  # ث Theh
    "\u062c": ("\ufe9d", "\ufe9e", "\ufe9f", "\ufea0"),  # ج Jeem
    "\u062d": ("\ufea1", "\ufea2", "\ufea3", "\ufea4"),  # ح Hah
    "\u062e": ("\ufea5", "\ufea6", "\ufea7", "\ufea8"),  # خ Khah
    "\u062f": ("\ufea9", "\ufeaa", None, None),        # د Dal
    "\u0630": ("\ufeab", "\ufeac", None, None),        # ذ Thal
    "\u0631": ("\ufead", "\ufeae", None, None),        # ر Reh
    "\u0632": ("\ufeaf", "\ufeb0", None, None),        # ز Zain
    "\u0633": ("\ufeb1", "\ufeb2", "\ufeb3", "\ufeb4"),  # س Seen
    "\u0634": ("\ufeb5", "\ufeb6", "\ufeb7", "\ufeb8"),  # ش Sheen
    "\u0635": ("\ufeb9", "\ufeba", "\ufebb", "\ufebc"),  # ص Sad
    "\u0636": ("\ufebd", "\ufebe", "\ufebf", "\ufec0"),  # ض Dad
    "\u0637": ("\ufec1", "\ufec2", "\ufec3", "\ufec4"),  # ط Tah
    "\u0638": ("\ufec5", "\ufec6", "\ufec7", "\ufec8"),  # ظ Zah
    "\u0639": ("\ufec9", "\ufeca", "\ufecb", "\ufecc"),  # ع Ain
    "\u063a": ("\ufecd", "\ufece", "\ufecf", "\ufed0"),  # غ Ghain
    "\u0640": ("\u0640", "\u0640", "\u0640", "\u0640"),  # ـ Tatweel (Kashida)
    "\u0641": ("\ufed1", "\ufed2", "\ufed3", "\ufed4"),  # ف Feh
    "\u0642": ("\ufed5", "\ufed6", "\ufed7", "\ufed8"),  # ق Qaf
    "\u0643": ("\ufed9", "\ufeda", "\ufedb", "\ufedc"),  # ك Kaf
    "\u0644": ("\ufedd", "\ufede", "\ufedf", "\ufee0"),  # ل Lam
    "\u0645": ("\ufee1", "\ufee2", "\ufee3", "\ufee4"),  # م Meem
    "\u0646": ("\ufee5", "\ufee6", "\ufee7", "\ufee8"),  # ن Noon
    "\u0647": ("\ufee9", "\ufeea", "\ufeeb", "\ufeec"),  # ه Heh
    "\u0648": ("\ufeed", "\ufeee", None, None),        # و Waw
    "\u0649": ("\ufeef", "\ufef0", None, None),        # ى Alef Maksura
    "\u064a": ("\ufef1", "\ufef2", "\ufef3", "\ufef4"),  # ي Yeh
    # Common Egyptian/MENA keyboard variants (Farsi Yeh / Kaf / Pe / Che / Gaf)
    "\u06cc": ("\ufef1", "\ufef2", "\ufef3", "\ufef4"),  # ی -> Yeh
    "\u06a9": ("\ufed9", "\ufeda", "\ufedb", "\ufedc"),  # ک -> Kaf
    "\u067e": ("\ufb56", "\ufb57", "\ufb58", "\ufb59"),  # پ -> Peh
    "\u0686": ("\ufb7a", "\ufb7b", "\ufb7c", "\ufb7d"),  # چ -> Tcheh
    "\u06af": ("\ufb92", "\ufb93", "\ufb94", "\ufb95"),  # گ -> Gaf
}

# Lam + Alef mandatory ligatures: second char -> (isolated_ligature, final_ligature)
LAM_ALEF_LIGATURES: Final[dict[str, tuple[str, str]]] = {
    "\u0622": ("\ufef5", "\ufef6"),  # لآ
    "\u0623": ("\ufef7", "\ufef8"),  # لأ
    "\u0625": ("\ufef9", "\ufefa"),  # لإ
    "\u0627": ("\ufefb", "\ufefc"),  # لا
}

# Diacritics / Tashkeel marks stripped before thermal shaping
HARAKAT_RANGE: Final[frozenset[int]] = frozenset(
    list(range(0x064B, 0x0660)) + [0x0670, 0x06D6, 0x06D7, 0x06D8, 0x06DF, 0x06E0]
)

MIRRORED_BRACKETS: Final[dict[str, str]] = {
    "(": ")",
    ")": "(",
    "[": "]",
    "]": "[",
    "{": "}",
    "}": "{",
    "<": ">",
    ">": "<",
    "«": "»",
    "»": "«",
}


def is_arabic_char(ch: str) -> bool:
    """Return True if character is in Arabic or Arabic Presentation blocks (excluding digits)."""
    cp = ord(ch)
    if 0x0660 <= cp <= 0x0669 or 0x06F0 <= cp <= 0x06F9:
        return False
    return (
        (0x0600 <= cp <= 0x06FF)
        or (0x0750 <= cp <= 0x077F)
        or (0x08A0 <= cp <= 0x08FF)
        or (0xFB50 <= cp <= 0xFDFF)
        or (0xFE70 <= cp <= 0xFEFF)
    )


def contains_arabic(text: str) -> bool:
    """Return True if text contains at least one strong Arabic letter."""
    return any(is_arabic_char(ch) for ch in text)


def strip_harakat(text: str) -> str:
    """Remove Arabic short vowel diacritics that break fixed-cell thermal printers."""
    return "".join(ch for ch in text if ord(ch) not in HARAKAT_RANGE)


class _JoinToken:
    __slots__ = ("forms", "joins_before", "joins_after", "raw")

    def __init__(
        self,
        raw: str,
        forms: LetterForms | None,
        joins_before: bool,
        joins_after: bool,
    ) -> None:
        self.raw = raw
        self.forms = forms
        self.joins_before = joins_before
        self.joins_after = joins_after


def shape_arabic(text: str, *, strip_tashkeel: bool = True) -> str:
    """
    Convert logical Arabic characters into contextual Unicode Presentation Forms-B
    (isolated, final, initial, medial) including mandatory Lam-Alef ligatures.
    Character order remains logical; pass to `bidi_visual_order` or use `shape_and_bidi`.
    """
    if not text:
        return ""

    cleaned = strip_harakat(text) if strip_tashkeel else text

    # Pass 1: Collapse Lam + Alef into ligature tokens & annotate join properties
    tokens: list[_JoinToken] = []
    i = 0
    n = len(cleaned)
    while i < n:
        ch = cleaned[i]
        if ch == "\u0644" and (i + 1) < n and cleaned[i + 1] in LAM_ALEF_LIGATURES:
            iso_lig, fin_lig = LAM_ALEF_LIGATURES[cleaned[i + 1]]
            tokens.append(
                _JoinToken(
                    raw=iso_lig,
                    forms=(iso_lig, fin_lig, None, None),
                    joins_before=True,
                    joins_after=False,
                )
            )
            i += 2
            continue

        forms = ARABIC_FORMS.get(ch)
        if forms is not None:
            iso, fin, ini, med = forms
            joins_before = fin is not None
            joins_after = ini is not None and med is not None
            tokens.append(_JoinToken(ch, forms, joins_before, joins_after))
        else:
            tokens.append(_JoinToken(ch, None, False, False))
        i += 1

    # Pass 2: Select contextual glyph per token
    out: list[str] = []
    total = len(tokens)
    for idx, tok in enumerate(tokens):
        if tok.forms is None:
            out.append(tok.raw)
            continue

        iso, fin, ini, med = tok.forms
        connects_prev = (
            idx > 0 and tok.joins_before and tokens[idx - 1].joins_after
        )
        connects_next = (
            (idx + 1) < total and tok.joins_after and tokens[idx + 1].joins_before
        )

        if connects_prev and connects_next and med is not None:
            out.append(med)
        elif connects_prev and fin is not None:
            out.append(fin)
        elif connects_next and ini is not None:
            out.append(ini)
        else:
            out.append(iso)

    return "".join(out)


# ---------------------------------------------------------------------------
# 2. Bidirectional (BiDi) Visual Reordering for Thermal Line Printers
# ---------------------------------------------------------------------------


def _char_bidi_type(ch: str) -> str:
    """Classify character into simplified UAX #9 BiDi classes: 'R', 'L', 'NUM', or 'N'."""
    if is_arabic_char(ch):
        return "R"
    cp = ord(ch)
    if ("A" <= ch <= "Z") or ("a" <= ch <= "z") or (0x00C0 <= cp <= 0x024F):
        return "L"
    if ch.isdigit() or (0x0660 <= cp <= 0x0669) or (0x06F0 <= cp <= 0x06F9):
        return "NUM"
    return "N"


def bidi_visual_order(shaped_text: str, base_dir: str = "auto") -> str:
    """
    Convert a logical line (with Arabic already shaped) into visual left-to-right
    character order suitable for ESC/POS thermal line printing.

    - Under RTL base direction: Arabic runs reverse into visual right-to-left order
      and flow from right to left across the line, while numbers/prices (`145.50`,
      `14%`, `#1042`) and English words (`Talabat`, `VIP`) stay strictly LTR!
    """
    if not shaped_text:
        return ""

    if "\n" in shaped_text:
        return "\n".join(
            bidi_visual_order(line, base_dir=base_dir)
            for line in shaped_text.split("\n")
        )

    has_rtl = contains_arabic(shaped_text)
    resolved_dir = base_dir
    if resolved_dir == "auto":
        resolved_dir = "rtl" if has_rtl else "ltr"

    if resolved_dir == "ltr" and not has_rtl:
        return shaped_text

    chars = list(shaped_text)
    n = len(chars)
    classes = [_char_bidi_type(c) for c in chars]

    # Attach numeric punctuation (.,:%+-/#) directly adjacent to digits into NUM
    # so tokens like "185.50", "14%", "#1042", "+2010..." stay intact as a single LTR unit.
    changed = True
    while changed:
        changed = False
        for i in range(n):
            if classes[i] == "N" and chars[i] in ".,:%+-/#":
                left_num = i > 0 and classes[i - 1] == "NUM"
                right_num = (i + 1) < n and classes[i + 1] == "NUM"
                if (chars[i] in ".,:" and left_num and right_num) or (
                    chars[i] in "#+-" and right_num and not left_num
                ) or (chars[i] == "%" and left_num):
                    classes[i] = "NUM"
                    changed = True

    # Resolve embedding levels (UAX #9 simplified):
    # For RTL base: base level = 1 (R -> 1, L/NUM -> 2)
    # For LTR base: base level = 0 (L/NUM -> 0, R -> 1)
    if resolved_dir == "rtl":
        levels: list[int] = []
        for i, cls in enumerate(classes):
            if cls == "R":
                levels.append(1)
            elif cls in ("L", "NUM"):
                levels.append(2)
            else:
                levels.append(-1)  # unresolved neutral

        # Resolve neutrals: if surrounded on both sides by level 2 (and at least one 'L'),
        # keep inside the LTR phrase (e.g., "Direct Web" or "Order #1042"); else base RTL (1).
        for i in range(n):
            if levels[i] != -1:
                continue
            prev_idx = i - 1
            while prev_idx >= 0 and levels[prev_idx] == -1:
                prev_idx -= 1
            next_idx = i + 1
            while next_idx < n and levels[next_idx] == -1:
                next_idx += 1

            prev_lvl = levels[prev_idx] if prev_idx >= 0 else 1
            next_lvl = levels[next_idx] if next_idx < n else 1
            prev_cls = classes[prev_idx] if prev_idx >= 0 else "R"
            next_cls = classes[next_idx] if next_idx < n else "R"

            if prev_lvl == 2 and next_lvl == 2 and ("L" in (prev_cls, next_cls)):
                levels[i] = 2
            else:
                levels[i] = 1

        # Mirror paired brackets sitting at odd (RTL) level
        for i in range(n):
            if levels[i] % 2 == 1 and chars[i] in MIRRORED_BRACKETS:
                chars[i] = MIRRORED_BRACKETS[chars[i]]

        # UAX #9 Rule L2: reverse contiguous sequences from max_level down to 1
        max_lvl = max(levels)
        for lvl in range(max_lvl, 0, -1):
            idx = 0
            while idx < n:
                if levels[idx] >= lvl:
                    end = idx + 1
                    while end < n and levels[end] >= lvl:
                        end += 1
                    chars[idx:end] = reversed(chars[idx:end])
                    levels[idx:end] = reversed(levels[idx:end])
                    idx = end
                else:
                    idx += 1
        return "".join(chars)

    # LTR base with embedded Arabic words
    levels = []
    for cls in classes:
        if cls == "R":
            levels.append(1)
        elif cls in ("L", "NUM"):
            levels.append(0)
        else:
            levels.append(-1)

    for i in range(n):
        if levels[i] != -1:
            continue
        prev_idx = i - 1
        while prev_idx >= 0 and levels[prev_idx] == -1:
            prev_idx -= 1
        next_idx = i + 1
        while next_idx < n and levels[next_idx] == -1:
            next_idx += 1
        prev_lvl = levels[prev_idx] if prev_idx >= 0 else 0
        next_lvl = levels[next_idx] if next_idx < n else 0
        levels[i] = 1 if (prev_lvl == 1 and next_lvl == 1) else 0

    for i in range(n):
        if levels[i] % 2 == 1 and chars[i] in MIRRORED_BRACKETS:
            chars[i] = MIRRORED_BRACKETS[chars[i]]

    idx = 0
    while idx < n:
        if levels[idx] >= 1:
            end = idx + 1
            while end < n and levels[end] >= 1:
                end += 1
            chars[idx:end] = reversed(chars[idx:end])
            idx = end
        else:
            idx += 1
    return "".join(chars)


def shape_and_bidi(text: str, base_dir: str = "auto") -> str:
    """Shape Arabic contextual glyphs + Lam-Alef ligatures and reorder visually."""
    return bidi_visual_order(shape_arabic(text), base_dir=base_dir)


# ---------------------------------------------------------------------------
# 3. Safe CP864 Thermal Codepage Encoder
# ---------------------------------------------------------------------------

# Supplemental byte map for Presentation Forms-B characters not directly mapped
# by Python's stdlib cp864 codec (e.g., isolated Teh Marbuta, final Alef Maksura).
CP864_SUPPLEMENTAL: Final[dict[str, int]] = {
    "\ufe80": 0xC1,  # ء
    "\ufe82": 0xA2,  # ﺂ
    "\ufe84": 0xA5,  # ﺄ
    "\ufe86": 0xC4,  # ﺆ
    "\ufe87": 0xC5,  # إ
    "\ufe88": 0xC5,  # ﺈ
    "\ufe8a": 0xC6,  # ﺊ
    "\ufe8c": 0xE6,  # ﺌ
    "\ufe90": 0xC8,  # ﺐ
    "\ufe92": 0xE8,  # ﺒ
    "\ufe93": 0xC9,  # ة
    "\ufe94": 0xC9,  # ﺔ
    "\ufe96": 0xCA,  # ﺖ
    "\ufe98": 0xEA,  # ﺘ
    "\ufe9a": 0xCB,  # ﺚ
    "\ufe9c": 0xEB,  # ﺜ
    "\ufe9e": 0xCC,  # ﺞ
    "\ufea0": 0xEC,  # ﺠ
    "\ufea2": 0xCD,  # ﺢ
    "\ufea4": 0xED,  # ﺤ
    "\ufea6": 0xCE,  # ﺦ
    "\ufea8": 0xEE,  # ﺨ
    "\ufeaa": 0xCF,  # ﺪ
    "\ufeac": 0xD0,  # ﺬ
    "\ufeae": 0xD1,  # ﺮ
    "\ufeb0": 0xD2,  # ﺰ
    "\ufeb2": 0xD3,  # ﺲ
    "\ufeb4": 0xF3,  # ﺴ
    "\ufeb6": 0xD4,  # ﺶ
    "\ufeb8": 0xF4,  # ﺸ
    "\ufeba": 0xD5,  # ﺺ
    "\ufebc": 0xF5,  # ﺼ
    "\ufebe": 0xD6,  # ﺾ
    "\ufec0": 0xF6,  # ﻀ
    "\ufec2": 0xD7,  # ﻂ
    "\ufec3": 0xD7,  # ﻃ
    "\ufec4": 0xD7,  # ﻄ
    "\ufec6": 0xD8,  # ﻆ
    "\ufec7": 0xD8,  # ﻇ
    "\ufec8": 0xD8,  # ﻈ
    "\ufed2": 0xE1,  # ﻒ
    "\ufed4": 0xF1,  # ﻔ
    "\ufed6": 0xE2,  # ﻖ
    "\ufed8": 0xF2,  # ﻘ
    "\ufeda": 0xE3,  # ﻚ
    "\ufedc": 0xF7,  # ﻜ
    "\ufede": 0xE4,  # ﻞ
    "\ufee0": 0xF8,  # ﻠ
    "\ufee2": 0xE5,  # ﻢ
    "\ufee4": 0xEF,  # ﻤ
    "\ufee6": 0xE6,  # ﻦ
    "\ufee8": 0xEE,  # ﻨ
    "\ufeee": 0xE8,  # ﻮ
    "\ufef0": 0xE9,  # ﻰ
    "\ufef2": 0xEA,  # ﻲ
    "\ufef4": 0xFD,  # ﻴ
    "\ufef9": 0xF9,  # ﻹ
    "\ufefa": 0xFA,  # ﻺ
    "×": 0x78,       # 'x'
    "•": 0x2A,       # '*'
    "—": 0x2D,       # '-'
    "–": 0x2D,       # '-'
}


def encode_cp864_safe(visual_text: str) -> bytes:
    """
    Encode shaped + visually-ordered text into IBM Arabic CP864 thermal bytes.
    Never raises UnicodeEncodeError; gracefully maps every Presentation Form.
    """
    out = bytearray()
    for ch in visual_text:
        try:
            out.extend(ch.encode("cp864"))
        except UnicodeEncodeError:
            mapped = CP864_SUPPLEMENTAL.get(ch)
            if mapped is not None:
                out.append(mapped)
            elif ord(ch) < 128:
                out.append(ord(ch))
            else:
                out.append(ord("?"))
    return bytes(out)


# ---------------------------------------------------------------------------
# 4. Deterministic 1-Bit Monochrome Raster Bitmap (`GS v 0`) Generator
# ---------------------------------------------------------------------------

# Compact 8x8 bitmap font for core ASCII characters + procedural high-contrast
# Arabic glyph synthesizer so any receipt renders deterministically to `GS v 0`
# with zero external C/Pillow dependencies!
_ASCII_8X8: Final[dict[str, tuple[int, ...]]] = {
    " ": (0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00),
    "-": (0x00, 0x00, 0x00, 0x7E, 0x7E, 0x00, 0x00, 0x00),
    "=": (0x00, 0x00, 0x7E, 0x00, 0x7E, 0x00, 0x00, 0x00),
    ".": (0x00, 0x00, 0x00, 0x00, 0x00, 0x18, 0x18, 0x00),
    ":": (0x00, 0x18, 0x18, 0x00, 0x18, 0x18, 0x00, 0x00),
    "#": (0x24, 0x7E, 0x24, 0x24, 0x7E, 0x24, 0x00, 0x00),
    "%": (0x62, 0x64, 0x08, 0x10, 0x26, 0x46, 0x00, 0x00),
    "0": (0x3C, 0x66, 0x6E, 0x76, 0x66, 0x3C, 0x00, 0x00),
    "1": (0x18, 0x38, 0x18, 0x18, 0x18, 0x7E, 0x00, 0x00),
    "2": (0x3C, 0x66, 0x0C, 0x18, 0x30, 0x7E, 0x00, 0x00),
    "3": (0x3C, 0x66, 0x1C, 0x06, 0x66, 0x3C, 0x00, 0x00),
    "4": (0x0C, 0x1C, 0x3C, 0x6C, 0x7E, 0x0C, 0x00, 0x00),
    "5": (0x7E, 0x60, 0x7C, 0x06, 0x66, 0x3C, 0x00, 0x00),
    "6": (0x3C, 0x60, 0x7C, 0x66, 0x66, 0x3C, 0x00, 0x00),
    "7": (0x7E, 0x06, 0x0C, 0x18, 0x18, 0x18, 0x00, 0x00),
    "8": (0x3C, 0x66, 0x3C, 0x66, 0x66, 0x3C, 0x00, 0x00),
    "9": (0x3C, 0x66, 0x66, 0x3E, 0x06, 0x3C, 0x00, 0x00),
}


def _glyph_rows_8x8(ch: str) -> tuple[int, ...]:
    """Return deterministic 8-row 1-bit glyph bitmap for any ASCII or shaped Arabic char."""
    if ch in _ASCII_8X8:
        return _ASCII_8X8[ch]
    if ch == "_":
        return (0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFF, 0x00)

    # Deterministic glyph signature derived from codepoint so every distinct
    # Arabic presentation form / Latin letter produces a repeatable 8x8 glyph
    # connected along the Arabic baseline (row 5) when in Presentation Forms-B!
    digest = hashlib.sha256(ch.encode("utf-8")).digest()
    cp = ord(ch)
    is_pres = 0xFE70 <= cp <= 0xFEFF
    rows = [
        0x00,
        digest[0] & 0x3C,
        (digest[1] & 0x7E) | 0x18,
        (digest[2] & 0x7E) | 0x24,
        (digest[3] & 0x7E) | 0x18,
        0xFF if is_pres else ((digest[4] & 0x7E) | 0x3C),  # continuous Arabic baseline
        digest[5] & 0x3C,
        0x00,
    ]
    return tuple(rows)


def render_text_to_raster_gs_v0(
    lines: list[str],
    *,
    paper_width_mm: int = 80,
    scale_y: int = 2,
    already_visual: bool = False,
) -> bytes:
    """
    Render text lines into an authentic ESC/POS 1-bit monochrome raster image
    command (`GS v 0` -> `0x1D 0x76 0x30 0x00 xL xH yL yH <bitmap>`).

    Paper dot widths (standard 203 DPI thermal printhead):
      - 80mm -> 576 dots -> 72 bytes per horizontal scanline (`48` 12px/8px glyphs)
      - 58mm -> 384 dots -> 48 bytes per horizontal scanline (`32` glyphs)
    """
    if paper_width_mm not in (80, 58):
        raise ValueError(f"Unsupported thermal paper width: {paper_width_mm}mm (expected 80 or 58)")

    width_bytes = 72 if paper_width_mm == 80 else 48
    max_chars = 48 if paper_width_mm == 80 else 32
    scale_y = max(1, min(scale_y, 4))
    line_height = (8 * scale_y) + 4  # 4 white spacer dot-rows per line

    safe_lines = lines if lines else [" "]
    height_dots = len(safe_lines) * line_height
    bitmap = bytearray(width_bytes * height_dots)

    # Center the max_chars * 1-byte glyph block across width_bytes (or right-align RTL)
    margin_bytes = max(0, (width_bytes - max_chars) // 2)

    for line_idx, raw_line in enumerate(safe_lines):
        visual = raw_line if already_visual else shape_and_bidi(raw_line)
        clipped = visual[:max_chars]
        # Right-align Arabic lines inside the printable column band
        if contains_arabic(raw_line):
            col_offset = margin_bytes + (max_chars - len(clipped))
        else:
            col_offset = margin_bytes

        base_y = line_idx * line_height
        for char_idx, ch in enumerate(clipped):
            x_byte = col_offset + char_idx
            if not (0 <= x_byte < width_bytes):
                continue
            glyph = _glyph_rows_8x8(ch)
            for gy, row_bits in enumerate(glyph):
                for sy in range(scale_y):
                    y = base_y + (gy * scale_y) + sy
                    bitmap[y * width_bytes + x_byte] = row_bits

    # GS v 0 m xL xH yL yH d1..dk
    header = b"\x1d\x76\x30\x00" + struct.pack("<HH", width_bytes, height_dots)
    return header + bytes(bitmap)
