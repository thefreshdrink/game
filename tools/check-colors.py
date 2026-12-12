"""Цвета в коде — только из палитры (tools/palette.py).

Автоматизирует пункт «grep -n "#" src -r» из проверки перед «готово»
(CLAUDE.md): ищет hex-цвета (#RGB, #RGBA, #RRGGBB, #RRGGBBAA), rgb()/rgba()
с числами (через запятую и через пробел, `rgb(235 163 49 / .5)`),
hsl()/hsla() и цвета словом (`'red'`, `color: orange`) в src/, index.html и
public/manifest.webmanifest. Цвет вне ALLOWED — строка с файлом и номером,
выход с кодом 1.

hsl() переводится в RGB с округлением и сверяется с палитрой так же.

Цвет словом ищется только там, где строка заведомо цвет: fillStyle /
strokeStyle / shadowColor = '…', addColorStop(…, '…'), свойства CSS
color / background / background-color / *-color / fill / stroke, ключи
манифеста theme_color / background_color и meta theme-color. Слово
'gold' как имя бруска Башни поэтому цветом не считается. Из слов в палитре
только black (#000000) и white (#FFFFFF); transparent, currentColor,
inherit, none и другие ключевые слова CSS — не цвет. Шорткаты вроде
`border: 1px solid red` не разбираются.

#RGBA (четыре знака) считается цветом, только если в нём есть цифра:
слова из одних букв a–f (#fade, #face, #cafe) — это якоря и id, а не
цвета. Цвет вроде #ffff или #eeee из одних букв так пропустится — в CSS
и canvas его лучше писать шестью знаками.

rgb() со вставкой `${…}` не проверяется: такой цвет вычисляется из
пикселей ассета, а ассеты проверяет check-asset.py.

    python3 tools/check-colors.py
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from palette import ALLOWED  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = ['index.html', 'public/manifest.webmanifest']
EXTS = ('.js', '.mjs', '.css', '.html')

HEX = re.compile(r'#([0-9A-Fa-f]{8}|[0-9A-Fa-f]{6}|(?=[A-Fa-f]*\d)[0-9A-Fa-f]{4}|[0-9A-Fa-f]{3})\b')
SEP = r'(?:\s*,\s*|\s+)'
RGB = re.compile(r'rgba?\(\s*(\d+)' + SEP + r'(\d+)' + SEP + r'(\d+)')
HSL = re.compile(r'hsla?\(\s*(-?\d+(?:\.\d+)?)(?:deg)?' + SEP +
                 r'(\d+(?:\.\d+)?)%' + SEP + r'(\d+(?:\.\d+)?)%')
# цвет словом — только в местах, где строка заведомо цвет (см. шапку)
NAMED = [
    re.compile(r'\b(?:fillStyle|strokeStyle|shadowColor)\s*=\s*([\'"`])([A-Za-z]+)\1'),
    re.compile(r'\baddColorStop\([^,()]+,\s*([\'"`])([A-Za-z]+)\1'),
    re.compile(r'"(?:theme_color|background_color)"\s*:\s*(")([A-Za-z]+)"'),
    re.compile(r'name=["\']theme-color["\'][^>]*content=(["\'])([A-Za-z]+)\1'),
    re.compile(r'(?<![\w-])(?:color|background|background-color|[a-z-]+-color|fill|stroke)'
               r'\s*:\s*()([A-Za-z]+)(?=\s*(?:;|}|!|$))'),
]
WORDS = {'black': (0, 0, 0), 'white': (255, 255, 255)}
NOT_COLOR = {'transparent', 'currentcolor', 'inherit', 'initial', 'unset',
             'revert', 'none', 'auto'}


def parse_hex(h):
    if len(h) in (3, 4):
        h = ''.join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def hsl_to_rgb(h, s, l):
    h, s, l = (h % 360) / 360, min(s, 100) / 100, min(l, 100) / 100
    if s == 0:
        v = round(l * 255)
        return (v, v, v)
    q = l * (1 + s) if l < 0.5 else l + s - l * s
    p = 2 * l - q

    def ch(t):
        t %= 1
        if t < 1 / 6:
            return p + (q - p) * 6 * t
        if t < 1 / 2:
            return q
        if t < 2 / 3:
            return p + (q - p) * (2 / 3 - t) * 6
        return p
    return tuple(round(ch(h + d) * 255) for d in (1 / 3, 0, -1 / 3))


def named(line):
    """[(текст, rgb или None)] — цвета словом; None — слово вне палитры."""
    out = []
    for rx in NAMED:
        for m in rx.finditer(line):
            w = m.group(2)
            if w.lower() in NOT_COLOR:
                continue
            out.append((w, WORDS.get(w.lower())))
    return out


def targets():
    for f in FILES:
        p = os.path.join(ROOT, f)
        if os.path.exists(p):
            yield p
    for d, _, names in os.walk(os.path.join(ROOT, 'src')):
        for n in sorted(names):
            if n.endswith(EXTS):
                yield os.path.join(d, n)


def main():
    bad = seen = 0
    for path in targets():
        rel = os.path.relpath(path, ROOT)
        with open(path, encoding='utf-8') as fh:
            for ln, line in enumerate(fh, 1):
                found = [(m.group(0), parse_hex(m.group(1))) for m in HEX.finditer(line)]
                found += [(m.group(0) + ')', tuple(int(x) for x in m.groups()))
                          for m in RGB.finditer(line)]
                found += [(m.group(0) + ')', hsl_to_rgb(*(float(x) for x in m.groups())))
                          for m in HSL.finditer(line)]
                found += named(line)
                for text, rgb in found:
                    seen += 1
                    if rgb not in ALLOWED:
                        bad += 1
                        print(f'{rel}:{ln}: {text} — нет в палитре')
    print(f'цвета в коде: {seen - bad} из {seen} в палитре')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
