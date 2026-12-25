from html import escape
import json
from pathlib import Path
import xml.etree.ElementTree as ET
from suite import save,read


def junit(out,summary):
    suite=ET.Element('testsuite',name='gdmini.compat')
    for name,row in summary['cases'].items():
        for key in ('compatibility','regression','injection','reference','error'):
            if key not in row:continue
            test=ET.SubElement(suite,'testcase',classname=name,name=key)
            result=row[key]
            if key=='error' or not result['passed']:
                msg=repr(result) if key=='error' else 'first mismatch '+str(result.get('first'))
                ET.SubElement(test,'failure',message=msg[:800]).text=json.dumps(result,ensure_ascii=False)[:18000]
    for name,error in summary['failures'].items():
        test=ET.SubElement(suite,'testcase',classname='gate',name=name)
        ET.SubElement(test,'failure',message=str(error)[:800]).text=str(error)
    suite.set('tests',str(len(suite)))
    suite.set('failures',str(len(suite.findall('testcase/failure'))))
    ET.indent(suite)
    ET.ElementTree(suite).write(out/'junit.xml',encoding='utf-8',xml_declaration=True)


def tracks_html(r,key,kind):
    parts=[]
    for name,pair in r.get('tracks',{}).items():
        parts.append(f'<h3>单端画面与逻辑　{escape(name)}</h3>')
        for source,label,subdir in [('reference','Godot','official'),('actual','JS',kind)]:
            track=pair[source]
            parts.append('<details><summary>'+label+f'　{track["samples"]} 次本端观测　'
                         f'首次移动在第 {track["first_visible"]} 帧　最大坐标偏差 {track["max_px"]} px</summary>')
            parts.append('<table><tr><th>本端画面</th><th>逻辑中心 px</th><th>图中中心 px</th></tr>')
            for sample in track['path']:
                frame=sample['frame']
                path=f'data/{key}/{subdir}/frame-{frame:04d}.png'
                def fmt(p):
                    return '未检测到' if p is None else ', '.join(f'{v:.3f}'.rstrip('0').rstrip('.') for v in p)
                parts.append(f'<tr><td><a href="{path}">第 {frame} 帧</a></td>'
                             f'<td>{fmt(sample["logic_px"])}</td><td>{fmt(sample["visible_px"])}</td></tr>')
            parts.append('</table></details>')
    return ''.join(parts)


def picks_html(out,key,kind):
    env=out/'data'/key/kind/'environment.json'
    if not env.is_file():return ''
    meta=read(env)
    picks=meta.get('picks')
    if not picks:return ''
    w,h=meta['screen']
    parts=[f'<h3>外部点击证据　{w} × {h} CSS px　DPR {meta["dpr"]}</h3>',
           '<p>用输入前的 JS 实际画面定位目标。验收时从原始 PNG 重新计算边界，右和下边界不计入命中。</p>',
           '<table><tr><th>位置</th><th>动作</th><th>输入前画面</th><th>目标边界（物理 px）</th>'
           '<th>外部坐标（CSS px）</th></tr>']
    for p in picks:
        frame=p['frame']-1
        path=f'data/{key}/{kind}/frame-{frame:04d}.png'
        action='按下' if p['down'] else '松开'
        parts.append(f'<tr><td>{escape(p["aim"])}</td><td>{action}</td><td><a href="{path}">第 {frame} 帧</a></td>'
                     f'<td>{escape(str(p["box"]))}</td><td>{escape(str(p["screen"]))}</td></tr>')
    parts.append(f'</table><a href="data/{key}/{kind}/environment.json">原始坐标记录</a>')
    return ''.join(parts)


def show(out,summary):
    save(out/'summary.json',summary)
    junit(out,summary)
    parts=['''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GDMini · 兼容性验收</title>
<style>body{max-width:1020px;margin:auto;padding:24px;background:#f7f9fa;color:#162a40;font:15px/1.6 system-ui}
a{color:#1552a5}summary{cursor:pointer}details{background:white;padding:10px 14px;margin:8px 0;border:1px solid #dae1e8;border-radius:8px}
b{color:#126a55}strong{color:#a52616}small{color:#586b81}pre{white-space:pre-wrap;word-break:break-all}
h2{font-size:18px}h3{font-size:15px}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{padding:5px 8px;border-bottom:1px solid #dce5eb;text-align:left}tr:hover{background:#edf6fa}figcaption{color:#425166}section{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
img{max-height:275px;width:100%;object-fit:contain;background:#101820}figure{margin:0}p{margin:6px 0}
button{padding:6px 12px;border:1px solid #ccd6e0;border-radius:6px;cursor:pointer;background:#fff}
@media(max-width:580px){section{grid-template-columns:1fr}body{padding:14px}}input{padding:6px 12px;border:1px solid #ccd6e0;border-radius:6px}summary:focus-visible{outline:2px solid #1552a5}
details{overflow:auto}
</style>
<h1>GDMini 2D · 兼容性验收</h1>''']
    rows=summary['cases']
    count=sum(bool(v['passed']) for v in rows.values())
    parts.append(('<b>通过</b>' if summary['passed'] else '<strong>未通过</strong>')+
                 f"　{count} / {len(rows)} 组　 ·　"+escape(summary['command'])+
                 '　<a href="summary.json">明细</a>　<a href="junit.xml">JUnit</a>')
    if 'coverage' in summary:
        c=summary['coverage']
        parts.append(f'<p>行为要求 {c["satisfied"]} / {c["required"]}　 ·　关联成员 {c["associated"]} / {c["declared"]}　<a href="coverage.json">覆盖清单</a></p>')
    parts.append('<p><small>固定回放分别核对物理步和呈现帧。交互按事件和状态片段对照，帧号仅用于本地定位。毫秒数来自受控回放，不代表真机耗时。故障自检通过表示成功识别了错误。</small></p>')
    if 'version' in summary:parts.append('<p><small>Godot '+escape(summary['version'])+'　·　Chrome Canvas2D　·　SDK '+escape(summary.get('sdk','')[:12])+'</small></p>')
    parts.append('<button onclick="document.querySelectorAll(\'details.ok\').forEach(d=>d.hidden=!d.hidden)">切换仅看失败</button> <input type="search" aria-label="查找用例" placeholder="按用例名筛选" oninput="document.querySelectorAll(\'details[id]\').forEach(d=>d.hidden=!d.id.includes(this.value.trim().toLowerCase()))">')
    for label,error in summary['failures'].items():
        parts.append('<pre><strong>'+escape(label)+'</strong> '+escape(str(error))+'</pre>')
    for key,row in sorted(rows.items(),key=lambda x:x[1]['passed']):
        flags='class="ok"' if row['passed'] else 'open'
        badge='<b>通过</b>' if row['passed'] else '<strong>未通过</strong>'
        parts.append(f'<details id="case-{escape(key)}" {flags}><summary>{badge}　{escape(key)}　<small>{row.get("mode","")}</small></summary>')
        if 'error' in row:parts.append('<pre>'+escape(str(row['error']))+'</pre>')
        for field,name,kind in [('compatibility','官方对照','js'),('injection','故障自检','fault'),('regression','同后端回归','js'),('reference','原版复录','official')]:
            if field not in row:continue
            r=row[field]
            parts.append('<h2>'+name+(' · 通过' if r['passed'] else ' · 失败')+'</h2>')
            if 'first' in r and r['first'] is not None:
                parts.append('<p>最早差异　'+escape(str(r['first']))+'</p>')
            if 'timings' in r:
                base='锁定 JS' if field=='regression' else 'Godot'
                for point,t in r['timings'].items():
                    parts.append(f'<p>{escape(t["from_event"])} → {escape(point)}　{base} {t["reference_ms"]} ms　当前 {t["actual_ms"]} ms　预算 {t["limit_ms"]} ms</p>')
            if r.get('errors') or not r['passed']:
                parts.append('<pre>'+escape(json.dumps(r.get('errors',r),ensure_ascii=False,indent=2)[:2100])+'</pre>')
            if field in ('regression','reference'):continue
            parts.append(picks_html(out,key,kind))
            parts.append(tracks_html(r,key,kind))
            links=['frames','physics','events']+(['timeline'] if 'anchors' in r else [])
            for source,label in [('official','Godot'),(kind,'JS')]:
                parts.append('<p>'+label+'　'+' · '.join(f'<a href="data/{key}/{source}/{file}.json">{file}</a>' for file in links)+'</p>')
            for item,m in r.get('metrics',{}).items():
                pair=r.get('anchors',{}).get(item)
                left,right=(pair['reference'],pair['actual']) if pair else (int(item),int(item))
                file=item+'.png' if pair else 'frame-%04d.png'%left
                why=' · '+escape(', '.join(m['reasons'])) if m['reasons'] else ''
                parts.append(f'<p>{escape(item)}　<small>原版第 {left} 帧　当前第 {right} 帧　超限像素 {m["rejected_pixels"]}{why}</small></p><section>')
                for label,src in [('Godot',f'official/frame-{left:04d}.png'),('JS',f'{kind}/frame-{right:04d}.png'),('误差区域',f'diff-{kind}/{file}')]:
                    url=f'data/{key}/'+src
                    parts.append(f'<figure><a href="{url}"><img loading="lazy" alt="{label}" src="{url}"></a><figcaption>{label}</figcaption></figure>')
                parts.append('</section>')
        parts.append('</details>')
    (out/'index.html').write_text(''.join(parts)+'</html>','utf8')
