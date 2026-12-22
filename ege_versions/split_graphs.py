"""Create small graph URL maps for the published site, keeping source banks intact.
Only revisions opting into EGE_SPLIT_GRAPHS_V1 use this representation.
"""
import base64
import hashlib
import re

MARKER = '<!-- EGE_SPLIT_GRAPHS_V1 -->'
BANKS = {
    'task8_extra_images.js', 'task9.js', 'task11_images_1.js',
    'task11_images_2.js', 'task11_extra_images.js',
}
IMAGE = re.compile(rb'data:image/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/]+={0,2})', re.I)

def externalize(out, source):
    def substitute(match):
        fmt = match[1].lower().decode('ascii')
        if fmt == 'jpg':
            fmt = 'jpeg'
        payload = match[2]
        data = base64.b64decode(payload + b'=' * (-len(payload) % 4), validate=True)
        valid = (
            (fmt == 'png' and data.startswith(b'\x89PNG\r\n\x1a\n')) or
            (fmt == 'jpeg' and data.startswith(b'\xff\xd8\xff')) or
            (fmt == 'gif' and data.startswith((b'GIF87a', b'GIF89a'))) or
            (fmt == 'webp' and data[:4] == b'RIFF' and data[8:12] == b'WEBP')
        )
        if not valid:
            raise RuntimeError('Invalid embedded graph format: ' + fmt)
        rel = 'ege-objects/graph-' + hashlib.sha256(data).hexdigest() + '.' + fmt
        path = out / rel
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        return rel.encode('ascii')
    return IMAGE.sub(substitute, source)

def replace_once(data, before, after):
    if data.count(before) != 1:
        raise RuntimeError('Graph export integration point changed: ' + before.decode('utf-8', 'replace'))
    return data.replace(before, after, 1)

def patch_teacher_export(name, data):
    if name == 'app_core.js':
        # Games serialize graph HTML into script config, not just DOM img elements.
        # Embed only the selected graphs before saving the final HTML.
        for anchor in (
            b'function generateTowerGame()',
            b'function generateMotivationGame()',
            b'window.generateBattleGame = function generateBattleGame()',
        ):
            target = anchor.replace(b'function ', b'async function ', 1)
            data = replace_once(data, anchor, target)
        pattern = re.compile(rb'((?:let|const) blob = )new Blob\(\[finalHtml\],')
        portable = ('const egePortableHtml = await window.egeEmbedSplitGraphImages(finalHtml).catch(error => { alert("Не удалось загрузить рисунки. Повторите сохранение."); return null; });\n'
                    '        if (egePortableHtml === null) return;\n        ').encode('utf-8')
        data, count = pattern.subn(lambda m: portable + m[1] + b'new Blob([egePortableHtml],', data)
        if count != 3:
            raise RuntimeError('Graph game export integration points changed')
    elif name == 'presentations.js':
        before = b'function generateAndDownloadPresentationHTML('
        data = replace_once(data, before, b'async ' + before)
        portable = ('const egePortableHtml = await window.egeEmbedSplitGraphImages(fullHTML).catch(error => { alert("Не удалось загрузить рисунки. Повторите сохранение."); return null; });\n'
                    '    if (egePortableHtml === null) return;\n'
                    '    let blob = new Blob([egePortableHtml],').encode('utf-8')
        data = replace_once(data, b'let blob = new Blob([fullHTML],', portable)
    elif name == 'pdf_export.js':
        # The free generator shares this script but has no split graph helper.
        before = b'async function renderPdf(html,job) {'
        data = replace_once(data, before, before + b'\n    if (window.egeEmbedSplitGraphImages) html = await window.egeEmbedSplitGraphImages(html);')
    return data
