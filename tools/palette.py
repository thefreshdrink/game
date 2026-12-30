"""Палитра проекта — один источник для всех скриптов в tools/.

Канон — таблица в CLAUDE.md и docs/design-system.md; если она меняется,
правится этот файл, а не копии в скриптах. Цвета — RGB-кортежи, имена —
роли из таблицы.
"""


def _rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


AIR = _rgb('#111111')          # фон / воздух
BODY = _rgb('#000000')         # тело объекта, темнее воздуха
LINE = _rgb('#FFFFFF')         # главный контур
LINE2 = _rgb('#B8B8B8')        # вторая линия двойного контура
FAR = _rgb('#4A4A4A')          # дальняя деталь
TEXTURE = _rgb('#808080')      # текстура, пунктир
VOID = tuple(_rgb(h) for h in (  # градации пустоты
    '#161616', '#1C1C1C', '#212121', '#252525', '#2A2A2A', '#2E2E2E'))
ACCENT = _rgb('#EBA331')       # «это можно тронуть»
GOLD_SHADE = _rgb('#B07A1C')   # тень золота — бруски и корона Башни, 2026-09-28

# Исключения, принятые сознательно (CLAUDE.md, «Визуал»)
STONE_DARK = _rgb('#232323')   # камень дороги (2026-08-27) и кладка Башни (2026-10-18)
STONE_LIGHT = _rgb('#A0A0A0')  # он же

CANON = {AIR, BODY, LINE, LINE2, FAR, TEXTURE, *VOID, ACCENT, GOLD_SHADE}
EXCEPTIONS = {STONE_DARK, STONE_LIGHT}
ALLOWED = CANON | EXCEPTIONS   # всё, что может встретиться в ассете

# Серая лестница, к которой iso-block.py приводит тон грани бруска
# (по яркости, от тёмного к светлому). Подмножество ALLOWED.
GREY_RAMP = [BODY, AIR, STONE_DARK, FAR, TEXTURE, LINE2, LINE]

assert set(GREY_RAMP) <= ALLOWED


def strip(path, cell=4):
    """Полоса канонических цветов — для color_image у pixflux."""
    from PIL import Image
    cols = sorted(CANON)
    im = Image.new('RGB', (cell * len(cols), cell))
    for i, c in enumerate(cols):
        im.paste(c, (i * cell, 0, (i + 1) * cell, cell))
    im.save(path)


def hexfile(path):
    """Файл палитры для Aseprite / Lospec: по цвету на строку, без решётки.

    Только канон, без исключений камня: исключения разрешены в двух
    тайлсетах, а не везде. Вместо архивного `tarot-journey.hex`.
    """
    with open(path, 'w', encoding='utf-8') as f:
        for c in sorted(CANON):
            f.write('%02x%02x%02x\n' % c)


def gpl(path):
    """Файл палитры для Pixelorama / GIMP (GIMP Palette), только канон."""
    with open(path, 'w', encoding='utf-8') as f:
        f.write('GIMP Palette\nName: Tarot Journey\nColumns: 0\n#\n')
        for c in sorted(CANON):
            f.write('%3d %3d %3d\t#%02X%02X%02X\n' % (c + c))


if __name__ == '__main__':
    import sys
    if sys.argv[1:2] == ['--strip'] and len(sys.argv) == 3:
        strip(sys.argv[2])
        print('записана полоса', len(CANON), 'цветов:', sys.argv[2])
    elif sys.argv[1:] == ['--hex']:
        print(' '.join('#%02X%02X%02X' % c for c in sorted(CANON)))
    elif sys.argv[1:2] == ['--hexfile'] and len(sys.argv) == 3:
        hexfile(sys.argv[2])
        print('записана палитра', len(CANON), 'цветов:', sys.argv[2])
    elif sys.argv[1:2] == ['--gpl'] and len(sys.argv) == 3:
        gpl(sys.argv[2])
        print('записана палитра', len(CANON), 'цветов:', sys.argv[2])
    else:
        print('python3 tools/palette.py --strip out.png | --hex | '
              '--hexfile out.hex | --gpl out.gpl')
        sys.exit(2)
