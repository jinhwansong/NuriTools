"""Optional maintainer step. Regenerate after adding UI strings (fonttools, brotli)."""
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
ui = root / "packages/ui"
source = ui / "node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2"
font = TTFont(source, recalcTimestamp=False)
characters = set(chr(code) for code in range(32, 127))
for group in ["apps", "packages"]:
    for filename in (root / group).glob("*/src/**/*.ts*"):
        characters.update(filename.read_text(encoding="utf-8"))
options = subset.Options()
options.name_IDs = ["*"]
options.name_languages = ["*"]
subsetter = subset.Subsetter(options=options)
subsetter.populate(text="".join(sorted(characters)))
subsetter.subset(font)
# The original family name is reserved. Preserve attribution, copyright and licensing.
for record in font["name"].names:
    if record.nameID in (1, 3, 4, 6, 16, 18, 21, 25) or record.nameID >= 256:
        before = record.toUnicode()
        after = before.replace("PretendardVariable", "NuriUI").replace("Pretendard", "NuriUI").replace("프리텐다드", "NuriUI")
        if record.nameID in (1, 4, 16, 18, 21):
            after = "Nuri UI"
        if record.nameID in (6, 25):
            after = "NuriUI"
        if before != after:
            record.string = after.encode(record.getEncoding())
font.flavor = "woff2"
target = ui / "src/nuri-ui.woff2"
font.save(target)
print(f"{len(characters)} source characters, {target.stat().st_size} bytes")
