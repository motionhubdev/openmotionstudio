"""Build static /skills pages and portable archives from the public skill tree. Python 3.10+."""
import argparse
import hashlib
import html
import json
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
REPO = 'motionhubdev/openmotionstudio'
escape = html.escape


def label(zh, en):
    return f'<span lang="zh-CN">{escape(zh)}</span><span lang="en">{escape(en)}</span>'


def archive(source, dest):
    # Reproducible across time zones, checkouts and zlib versions. All files are text.
    with zipfile.ZipFile(dest, 'w') as z:
        for path in sorted(source.rglob('*')):
            if path.is_symlink() or (path.is_file() and path.suffix not in {'.md', '.tsx', '.json', '.py'}):
                raise ValueError(f'Unexpected file in skill: {path}')
            if path.is_file():
                info = zipfile.ZipInfo(path.relative_to(source.parent).as_posix())
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                z.writestr(info, path.read_bytes())
    return hashlib.sha256(dest.read_bytes()).hexdigest()


def build(site, published):
    dest = site / 'skills'
    if dest.resolve() == ROOT / 'skills':
        raise ValueError('Never write site files into skill sources')
    dest.mkdir(parents=True, exist_ok=True)
    meta = json.loads((HERE / 'catalogue.json').read_text())
    folders = {p.name for p in (ROOT / 'skills').iterdir() if p.is_dir()}
    if folders != set(meta):
        raise ValueError('Update catalogue.json for the current skills')
    guides = json.loads(subprocess.check_output(['node', HERE / 'studio.mjs']))
    records = []
    for name, data in meta.items():
        source = ROOT / 'skills' / name
        if source.is_symlink() or not re.fullmatch(r'oms(-[a-z0-9]+)*', name):
            raise ValueError(name)
        manifest = json.loads((source / 'oms.json').read_text())
        version = manifest['version']
        if not re.fullmatch(r'\d+\.\d+\.\d+', version):
            raise ValueError(version)
        slug = name.removeprefix('oms-')
        page = dest / slug
        page.mkdir(exist_ok=True)
        digest = archive(source, page / 'package.tmp')
        filename = f'{name}-{version}-{digest[:12]}.zip'
        (page / 'package.tmp').replace(page / filename)
        data.update(id=slug, name=name, titleEn=manifest['name'],
                    summaryEn=manifest.get('description', 'Create an editable film from a brief and assets, check the result and export MP4.'),
                    title=data.get('title', manifest.get('nameZh')),
                    summary=data.get('summary', manifest.get('descriptionZh')),
                    command=None if name == 'oms' else '/' + manifest['id'],
                    version=version, sha256=digest, bytes=(page / filename).stat().st_size,
                    url=f'/skills/{slug}/{filename}', source=f'https://github.com/{REPO}/tree/main/skills/{name}')
        if name != 'oms':
            guide = guides[slug].encode()
            if not 0 < len(guide) <= 32768 or manifest['activation'] != 'command':
                raise ValueError(name)
            digest = hashlib.sha256(guide).hexdigest()
            file = f'guide-{version}-{digest[:12]}.md'
            (page / file).write_bytes(guide)
            data['studio'] = dict(manifest=manifest, bytes=len(guide), sha256=digest,
                                  url=f'/skills/{slug}/{file}')
        records.append(data)

    (dest / 'index.json').write_text(json.dumps({'schema': 1, 'skills': records}, ensure_ascii=False, indent=2)+'\n')
    for asset in ['style.css', 'copy.js']:
        shutil.copyfile(HERE / asset, dest / asset)
    warning = label('预览版 · 新命令尚未发布到 GitHub，请先使用 ZIP 安装。', 'Preview · New commands are pending publication on GitHub. Use the ZIP downloads for now.')
    banner = '' if published else f'<p class="notice">{warning}</p>'

    def emit(file, title, content, prefix=''):
        file.write_text(f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{title} · OpenMotionStudio</title>
<link rel="stylesheet" href="{prefix}style.css"><script defer src="{prefix}copy.js"></script></head>
<body><main><header><a href="https://openmotion.studio/"><i></i>OpenMotionStudio</a>
<a href="{prefix}index.html">Skills</a>
<a href="https://openmotion.studio/skill">OMS CLI ↗</a><a href="https://openmotion.studio/playbooks">Playbooks ↗</a><button id="language" type="button">English</button></header>{banner}{content}
<footer>{label('安装由本地 Agent 执行。请先审阅文件和依赖，确认外部模型的数据处理方式。', 'Your local agent installs the skill. Review its files, dependencies and model data policies first.')}</footer></main></body></html>''', encoding='utf8')

    cards = ''
    count = 0
    for item in records:
        name, slug = item['name'], item['id']
        title = label(item['title'], item['titleEn'])
        summary = label(item['summary'], item['summaryEn'])
        example = escape(item['example'])
        shortcut = item['command'] or label('Film · 默认', 'Film · Default')
        if item['command']:
            count += 1
            cards += f'''<a class="card" href="{slug}/index.html"><small>{count:02d}　 /　{shortcut}</small>
<h2>{title} ↗</h2><p>{summary}</p><code>{name}</code></a>'''
        steps = ''.join(label(zh, en) for zh, en in zip(item['output'], item['outputEn'], strict=True))
        dependencies = escape(' · '.join(item['needs']))
        deps_en = dependencies.replace('图像理解', 'Vision-capable agent')
        companion = item.get('companion')
        extra = ''
        if companion:
            extra = '<p>' + label('复刻还需要基础技能，离线安装请同时下载两个包。', 'Recreation also needs the base skill. Download both packages for offline setup.') + ' <a href="../oms/index.html">oms ↗</a></p>'
        chosen = name + (' ' + companion if companion else '')
        remote = f'npx skills add {REPO} --skill {chosen}'
        local = f'npx skills add ./{name}' + (' && npx skills add ./oms' if companion else '')
        command = remote if published else local
        prompt = f'请检查项目中是否已有 {chosen}。如缺少，先审阅来源并在当前项目运行 {command}。检查运行依赖（{dependencies}），缺少时告诉我。使用 {name} 完成任务。{example} 未经允许不要上传视频。'
        prompt_en = f'Check whether {chosen} is installed. If missing, review the source and run {command} in this project. Check for {deps_en} and tell me what is missing. Use {name}. {item["exampleEn"]} Ask before uploading video.'
        studio = label('设置 → Skills → 官方目录，安装或更新后，在对话框输入 / 选择命令。', 'Open Settings → Skills → Official catalog. Install or update, then type / in the composer.') if item['command'] else label('随 Studio 启动，无需安装。', 'Included with Studio and active by default.')
        raw = escape((ROOT / 'skills' / name / 'SKILL.md').read_text())
        emit(dest / slug / 'index.html', escape(item['titleEn']), f'''
<a class="back" href="../index.html">← {label('所有 Skills', 'All skills')}</a><h1>{title}</h1><code>{name} · v{item["version"]}</code>
<p>{summary}</p><div class="steps"><small>{label('输出示意', 'Sample output')}</small>{steps}</div>
<h2>{label('在 Studio 使用', 'Use in Studio')}</h2><p>{studio}</p><p>{shortcut}　{label(item['example'], item['exampleEn'])}</p>
<h2>{label('在 Coding Agent 使用', 'Use with a coding agent')}</h2><p>{label(dependencies, deps_en)}</p>{extra}
<p>{label('安装到当前项目，按提示选择 Codex 或 Claude Code。安装后可能需要新开会话。', 'Install in the current project. Select Codex or Claude Code when prompted, then start a fresh session if needed.')}</p>
<h3>{label('GitHub 安装命令', 'Install from GitHub')}</h3><pre>{remote}</pre><button>{label('复制命令', 'Copy command')}</button>
<h3>{label('ZIP 安装', 'Install from ZIP')}</h3><a class="download" download href="{Path(item["url"]).name}">{label('下载 ', 'Download ')}{name}.zip ↓</a>
<p>{label('解压至项目根目录，确认 ', 'Extract into the project root. Check that ')}{name}/SKILL.md{label(' 存在。在项目根目录执行', ' exists. Run this from the project root.')}</p><pre>{local}</pre><button>{label('复制本地命令', 'Copy local command')}</button>
<details><summary>{label('校验下载文件', 'Verify download')} · {item["bytes"]} bytes</summary><pre>SHA-256   {item["sha256"]}</pre></details>
<h3>{label('安装并使用', 'Install and use')} · {"GitHub" if published else label('解压后', 'After extracting')}</h3><pre><span lang="zh-CN">{prompt}</span><span lang="en">{escape(prompt_en)}</span></pre><button>{label('复制 Prompt', 'Copy prompt')}</button>
<details><summary>{label('预览 SKILL.md', 'Preview SKILL.md')}</summary><pre>{raw}</pre></details>
<a href="{item["source"]}">{label('GitHub 源码', 'Source on GitHub')} ↗</a>''', '../')
    emit(dest / 'index.html', 'Skills', f'''<h1>Skills<span>.</span></h1>
<p>{label('选一项创作任务。查看工作流、下载完整文件，或复制提示词交给 Coding Agent。', 'Choose a task. Preview the workflow, download the files or copy a prompt for your coding agent.')}</p>
<section>{cards}</section>''')


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--out', type=Path, default=ROOT / 'dist' / 'site')
    cli.add_argument('--published', action='store_true', help='Use remote prompts only after verifying GitHub discovery')
    options = cli.parse_args()
    if options.out.resolve().is_relative_to(ROOT / 'skills') or options.out.resolve() == ROOT:
        cli.error('Choose a separate site output folder')
    build(options.out, options.published)
