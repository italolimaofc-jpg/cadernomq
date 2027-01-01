"""Render the shared binding and engraved symbols as small transparent WebP files.
Requires Inkscape and Pillow with WebP support. Run from the repository root.
"""
from concurrent.futures import ThreadPoolExecutor
from itertools import product
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

from PIL import Image

ICONS = {
    "classica": '<path d="M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1Zm9 1v14"/>',
    "minimalista": '<path d="M7 3h10a1 1 0 0 1 1 1v17l-6-4-6 4V4a1 1 0 0 1 1-1Z"/>',
    "obstetricia": '<path d="M5 11c-1-3 2-4 3-6 1-4 7-5 9-2 2 2 0 6-2 7l-2-1c0 2 1 3 3 4 1 1 0 2 1 3 4 4 0 7-3 7M17 4c-2 2-4 2-6 2-1 4-4 5-6 10l-1 3c0 1 1 2 3 2l7 1c2-1 0-3-2-3l-4-1 1-3"/>',
    "ginecologia": '<path d="M3 7c-2-3 2-6 5-3l2 2h4l2-2c3-3 7 0 5 3m-16-1 2 3c1 6 4 6 4 9v3m8-15-2 3c-1 6-4 6-4 9v3M3 7c3 0 4 1 5 4m13-4c-3 0-4 1-5 4"/><ellipse cx="4" cy="10" rx="2" ry="2"/><ellipse cx="20" cy="10" rx="2" ry="2"/>',
    "pediatria": '<path d="M6 10C0 8 3 2 7 5c3-2 7-2 10 0 4-3 7 3 1 5 0 6-12 6-12 0Zm1 4c-6 2-5 6-2 4m12-4c6 2 5 6 2 4m-9 3h4m-3-10h2m-1 0v1"/><circle cx="7" cy="20" r="2.5"/><circle cx="17" cy="20" r="2.5"/><path d="M9 9h.1m5.9 0h.1"/>',
    "dermatologia": '<path d="M2 13h6c2 0 2 1 1 3-2 5 6 6 6 1 0-3-2-3 0-4h7M12 17c0-5 2-11 5-15M3 16h.1M6 19h.1M18 19h.1M21 16h.1"/>',
    "cardiologia": '<path d="M20 14 12 22l-8-8C-2 8 5 1 12 7c7-6 14 1 8 7Z"/><path d="M4 13h4l2-3 3 6 2-3h5"/>',
    "neurologia": '<path d="M12 5c-2-5-8-2-8 2-3 1-3 5-1 7-1 4 3 7 6 5 1 3 3 2 3 0Zm0 0c2-5 8-2 8 2 3 1 3 5 1 7 1 4-3 7-6 5-1 3-3 2-3 0M4 7q3-1 4 2m12-2q-3-1-4 2M3 14q3-2 5 1m13-1q-3-2-5 1"/>',
    "clinica-medica": '<path d="M5 3H3v6a5 5 0 0 0 10 0V3h-2m-3 11v2a5 5 0 0 0 10 0v-2"/><circle cx="18" cy="11" r="2.5"/>',
    "cirurgia": '<path d="m3 21 1-5 6-6 4 4-6 6Zm7-11 7-7 4-1-1 4-6 8m-7 3 2-2"/>',
    "ortopedia": '<path d="M4 14 14 4c0-4 5-4 5-1 4 0 4 5 0 6l-10 10c0 4-5 4-5 1-4 0-4-5 0-6Z"/>',
    "oftalmologia": '<path d="M2 12q10-14 20 0-10 14-20 0Z"/><circle cx="12" cy="12" r="3.4"/>',
    "psiquiatria": '<path d="M7 22v-4c-3-2-4-4-4-7a8 8 0 0 1 16-1l2 4-3 1v4h-5v3"/><path d="M8 11a3 3 0 1 1 5 2l-2 1v2m0 3h.1"/>',
    "saude-coletiva": '<circle cx="12" cy="7" r="3"/><path d="M6 21v-3a6 6 0 0 1 12 0v3ZM5 5a2.5 2.5 0 0 0 0 5m14-5a2.5 2.5 0 0 1 0 5M4 12a4 4 0 0 0-3 4v2h3m16-6a4 4 0 0 1 3 4v2h-3"/>',
    "infectologia": '<circle cx="12" cy="12" r="7"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2m-9 3h.1m4.9 3h.1M11 15h.1"/>',
    "anatomia": '<path d="M7 11a6 6 0 1 1 10 0l-2 2v3H9v-3Zm2-2h.1m5.9 0h.1M12 12h.1M12 16v6m-7-4 7 2 7-2M6 22l6-2 6 2"/>',
    "farmacologia": '<path d="M4 20a5 5 0 0 1 0-7l9-9a5 5 0 1 1 7 7l-9 9a5 5 0 0 1-7 0ZM9 8l7 7m-9 2 2-2"/>',
    "pneumologia": "<path d=\"M12 2v7m-2 3 2-3 2 3M10 7c-1.2-2.2-3.1-2.6-4.6-.6C3 9.6 2 13.7 2 17.5c0 2.3 1.6 3.7 3.8 3l3.1-1.1c.8-.3 1.1-.9 1.1-1.8V7Zm4 0c1.2-2.2 3.1-2.6 4.6-.6C21 9.6 22 13.7 22 17.5c0 2.3-1.6 3.7-3.8 3l-3.1-1.1c-.8-.3-1.1-.9-1.1-1.8V7Z\"/><path d=\"m12 9-6 5m6-5 6 5\"/>",
    "hematologia": "<path d=\"M2.2 8.1C1.2 5.7 3.6 2.9 7.4 2.2s7.1.6 7.6 3.1-1.9 5-5.7 5.8-6.1-.6-7.1-3Z\"/><path d=\"M2.2 8.1c.2 1.6 2.1 3.7 4.7 3.7 4 .1 8.3-2.5 8.1-6.5M5.4 7.7c.4-1.2 2-2.2 3.5-2.4 1-.1 1.8.1 2.4.6\"/><path d=\"M9.4 17c1-2.6 4.6-3.4 8.3-2.2s5.6 3.6 4.5 5.8-4.7 2.5-8.1 1.5-5.6-3.1-4.7-5.1Z\"/><path d=\"M9.4 17c-.5 1.7.4 4.2 3.2 5.2 3.2 1.4 7.7 1.3 9.6-1.6M13 17.5c1.5-.7 3.7-.2 5 .9\"/>",
    "radiologia": "<path d=\"M3 7V5a2 2 0 0 1 2-2h2\"/><path d=\"M17 3h2a2 2 0 0 1 2 2v2\"/><path d=\"M21 17v2a2 2 0 0 1-2 2h-2\"/><path d=\"M7 21H5a2 2 0 0 1-2-2v-2\"/><path d=\"M7 12h10\"/>",
    "genetica": "<path d=\"m10 16 1.5 1.5\"/><path d=\"m14 8-1.5-1.5\"/><path d=\"M15 2c-1.798 1.998-2.518 3.995-2.807 5.993\"/><path d=\"m16.5 10.5 1 1\"/><path d=\"m17 6-2.891-2.891\"/><path d=\"M2 15c6.667-6 13.333 0 20-6\"/><path d=\"m20 9 .891.891\"/><path d=\"M3.109 14.109 4 15\"/><path d=\"m6.5 12.5 1 1\"/><path d=\"m7 18 2.891 2.891\"/><path d=\"M9 22c1.798-1.998 2.518-3.995 2.807-5.993\"/>",
    "bioquimica": "<circle cx=\"12\" cy=\"12\" r=\"1\"/><path d=\"M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5Z\"/><path d=\"M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z\"/>",
    "neonatologia": "<path d=\"M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5\"/><path d=\"M15 12h.01\"/><path d=\"M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1\"/><path d=\"M9 12h.01\"/>",
    "nutrologia": "<circle cx=\"12\" cy=\"12\" r=\"5.8\"/><circle cx=\"12\" cy=\"12\" r=\"4.1\"/><path d=\"M9 12c.8-1.8 2.3-2.3 3.1-.7.9-.5 2.2.1 2.5 1.5-.7 1.1-2.2 1.6-3.5 1.3-1.1-.2-1.8-1-2.1-2.1Z\"/><path d=\"M1.5 5v5.3c0 .9.6 1.7 1.5 1.7s1.5-.8 1.5-1.7V5M3 5v15M22 5c-1.1.5-1.5 2.1-1.5 4v4H22v7Z\"/>",
    "medicina-intensiva": "<path d=\"M2 4v16\"/><path d=\"M2 8h18a2 2 0 0 1 2 2v10\"/><path d=\"M2 17h20\"/><path d=\"M6 8v9\"/>",
    "emergencia": "<path d=\"M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2\"/>",
    "otorrinolaringologia": "<path d=\"M6 8.5a6.5 6.5 0 1 1 13 0c0 6-6 6-6 10a3.5 3.5 0 1 1-7 0\"/><path d=\"M15 8.5a2.5 2.5 0 0 0-5 0v1a2 2 0 1 1 0 4\"/>",
    "medicina-nuclear": "<path d=\"M12 12h.01\"/><path d=\"M14 15.4641a4 4 0 0 1-4 0L7.52786 19.74597 A 1 1 0 0 0 7.99303 21.16211 10 10 0 0 0 16.00697 21.16211 1 1 0 0 0 16.47214 19.74597z\"/><path d=\"M16 12a4 4 0 0 0-2-3.464l2.472-4.282a1 1 0 0 1 1.46-.305 10 10 0 0 1 4.006 6.94A1 1 0 0 1 21 12z\"/><path d=\"M8 12a4 4 0 0 1 2-3.464L7.528 4.254a1 1 0 0 0-1.46-.305 10 10 0 0 0-4.006 6.94A1 1 0 0 0 3 12z\"/>",
    "patologia": "<path d=\"M6 18h8\"/><path d=\"M3 22h18\"/><path d=\"M14 22a7 7 0 1 0 0-14h-1\"/><path d=\"M9 14h2\"/><path d=\"M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2Z\"/><path d=\"M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3\"/>",
    "imunologia": "<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"/><path d=\"M9 12h6\"/><path d=\"M12 9v6\"/>",
    "oncologia": "<path d=\"M8 4C10 1 14 1 16 4c2 3-1 7-4 11L7 22l-3-3 8-11c1-2 2-3 1-4M8 4c-2 3 1 7 4 11l5 7 3-3-8-11c-1-2-2-3-1-4\"/>",
    "residencia": "<path d=\"M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z\"/><path d=\"M22 10v6\"/><path d=\"M6 12.5V16a6 3 0 0 0 12 0v-3.5\"/>",
}
TONES = {
    "vinho": ("#943a50", "#611e32", "#35101f", "#cc7585", "#f9e7d3"),
    "vermelho": ("#d45052", "#9f2639", "#5c1420", "#ff9692", "#ffe9d6"),
    "creme": ("#f5e2d1", "#e3c1ac", "#b78b74", "#fff4e5", "#65303a"),
    "preto": ("#505053", "#29272d", "#161419", "#8a8189", "#f2ddc8"),
    "azul": ("#3263a4", "#214a83", "#142844", "#79a9ea", "#e9f3ff"),
    "rosa": ("#a94473", "#83345c", "#4a1936", "#e99aba", "#ffedf5"),
    "verde": ("#397654", "#2b5941", "#193529", "#82bb9b", "#eaf8ef"),
    "amarelo": ("#ba8a39", "#90661f", "#52370f", "#f5d388", "#fff6dc"),
    "roxo": ("#76519d", "#593776", "#351c4a", "#bd9bde", "#f7edff"),
}

def art(icon, tone):
    top, middle, dark, rim, ink = TONES[tone]
    page_lines = "".join(
        f'<path d="M{34+x} {258+x/2}h166q13 0 13-14V28" opacity="{opacity}"/>'
        for x, opacity in [(0, .40), (3, .35), (6, .23)]
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 228 289">
    <defs>
      <linearGradient id="cover" x2=".85" y2="1"><stop stop-color="{top}"/><stop offset=".48" stop-color="{middle}"/><stop offset="1" stop-color="{dark}"/></linearGradient>
      <linearGradient id="paper" x1=".5" x2="1" y2="1"><stop stop-color="#fff0dc"/><stop offset=".65" stop-color="#ebcfb6"/><stop offset="1" stop-color="#967264"/></linearGradient>
      <linearGradient id="ribbon" x2="1" y2="1"><stop stop-color="#ee5b58"/><stop offset="1" stop-color="#9d122b"/></linearGradient>
      <linearGradient id="spine"><stop stop-color="{dark}"/><stop offset=".40" stop-color="{top}"/><stop offset=".67" stop-color="{rim}"/><stop offset="1" stop-color="{middle}"/></linearGradient>
      <radialGradient id="shadow"><stop stop-color="#160910" stop-opacity=".51"/><stop offset="1" stop-color="#160910" stop-opacity="0"/></radialGradient>
      <pattern id="weave" width="3" height="3" patternUnits="userSpaceOnUse">
        <path d="M0 1h1m1 2h1" stroke="#ffefe2" stroke-width=".48" opacity=".19"/>
        <path d="M2 0v1M1 2v1" stroke="#170910" stroke-width=".55" opacity=".21"/>
      </pattern>
    </defs>
    <ellipse cx="114" cy="270" rx="113" ry="18" fill="url(#shadow)"/>
    <g transform="translate(1 1)">
      <rect x="23" y="15" width="202" height="258" rx="14" fill="{dark}" stroke="{rim}" stroke-opacity=".48" stroke-width="2"/>
      <rect x="27" y="15" width="192" height="252" rx="13" fill="url(#paper)" stroke="#9c7766"/>
      <g stroke="#77524b" fill="none" stroke-width="1">{page_lines}</g>
      <path d="M40 247h21v39l-11-6-10 8Z" fill="url(#ribbon)" stroke="#9c2437" stroke-width=".8"/>
      <path d="M13 0h188q13 0 13 13v232q0 13-13 13H13q-13 0-13-13V13Q0 0 13 0Z" fill="url(#cover)" stroke="{rim}" stroke-width="1.4" stroke-opacity=".85"/>
      <rect x="1" y="1" width="212" height="256" rx="12" fill="url(#weave)"/>
      <path d="M15 1h6v256h-6q-13 0-13-13V14Q2 1 15 1Z" fill="url(#spine)" opacity=".83"/>
      <path d="M22 4v250" stroke="{dark}" opacity=".75"/>
      <path d="M26 4h174q9 0 9 11M27 254h175q6 0 8-8" stroke="{rim}" stroke-opacity=".38" fill="none"/>
      <g transform="translate(69 83) scale(3.65)" fill="none" stroke="{ink}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">{ICONS[icon]}</g>
    </g></svg>"""

def render(pair):
    icon, tone = pair
    with TemporaryDirectory(prefix="notebook-cover-") as folder:
        source = Path(folder) / "cover.svg"
        png = source.with_suffix(".png")
        source.write_text(art(icon, tone))
        run(["inkscape", str(source), "--export-width=320", f"--export-filename={png}"], check=True, capture_output=True)
        # Keep the identity with the image through the existing upload/copy pipeline.
        xmp = f'<caderno-cover version="1" theme="{icon}" color="{tone}"/>'.encode()
        with Image.open(png) as image:
            image.save(Path("public/notebook-covers/frontal") / f"{icon}-{tone}.webp", quality=85, method=6, xmp=xmp)

if __name__ == "__main__":
    Path("public/notebook-covers/frontal").mkdir(parents=True, exist_ok=True)
    symbols = Path("public/notebook-covers/symbols")
    symbols.mkdir(parents=True, exist_ok=True)
    for theme, paths in ICONS.items():
        (symbols / f"{theme}.svg").write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
            'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'
            f'{paths}</svg>\n'
        )
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(render, product(ICONS, TONES)))
