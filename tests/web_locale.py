"""Godot project catalogs, native plural rules and automatic UI translation."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from p5_shared import HOME, TESTS, compare, compile_case, link, replay
from source import STOCK, Unsupported, import_assets, invoke, read, stage

PROJECT="""config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=500
window/size/viewport_height=320
[internationalization]
locale/fallback="fr"
locale/translations=PackedStringArray("res://common.en.translation", "res://common.zh_CN.translation", "res://menu.fr.po", "res://menu.ru.translation")
"""
CSV='''keys,en,zh_CN
PLAY,Play,开始游戏
GREET,"Hello, traveller!",你好
SKIP,Skip,跳过
NAME,Enter name,名字
WORD,Name,姓名
OTHER,More,更多
EMPTY,,空白
'''
RUSSIAN="""keys,?context,?plural,ru
COIN,,COINS,монета
,,,монеты
,,,монет
PLAY,,,Играть
WORD,noun,,Слово
WORD,verb,,Сказать
"""
FRENCH=r'''msgid ""
msgstr ""
"Language: fr\n"
"Content-Type: text/plain; charset=UTF-8\n"
"Plural-Forms: nplurals=2; plural=(n > 1);\n"

msgid "PLAY"
msgstr "Commencer"

msgid "NAME"
msgstr "Prénom"

msgid "GREET"
msgstr "Bienvenue"

msgctxt "verb"
msgid "WORD"
msgstr "Dire"

msgctxt "noun"
msgid "WORD"
msgstr "Mot"

msgid "COIN"
msgid_plural "COINS"
msgstr[0] "pièce"
msgstr[1] "pièces"

msgid "FALLBACK"
msgstr "Secours"
'''
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Control"]
offset_right = 500.0
offset_bottom = 320.0
script = ExtResource("1")
[node name="List" type="HBoxContainer" parent="."]
offset_right = 496.0
offset_bottom = 48.0
[node name="Title" type="Label" parent="List"]
layout_mode = 2
text = "PLAY"
[node name="Play" type="Button" parent="List"]
layout_mode = 2
text = "GREET"
[node name="Original" type="Label" parent="List"]
layout_mode = 2
text = "PLAY"
auto_translate_mode = 2
[node name="Option" type="OptionButton" parent="."]
offset_top = 60.0
offset_right = 192.0
offset_bottom = 100.0
selected = 0
item_count = 2
popup/item_0/text = "PLAY"
popup/item_1/text = "OTHER"
[node name="Bar" type="TabBar" parent="."]
offset_top = 120.0
offset_right = 420.0
offset_bottom = 160.0
tab_count = 2
tab_0/title = "PLAY"
tab_1/title = "OTHER"
[node name="Name" type="LineEdit" parent="."]
offset_top = 185.0
offset_right = 190.0
offset_bottom = 228.0
placeholder_text = "NAME"
"""
SCRIPT="""extends Control

var initial := tr("PLAY")

func switch_to(language: String):
    TranslationServer.set_locale(language)

func messages():
    var rows = [TranslationServer.get_locale(),TranslationServer.get_tool_locale(),TranslationServer.get_loaded_locales(),
        ProjectSettings.get_setting("internationalization/locale/translations"),
        ProjectSettings.get_setting("internationalization/locale/fallback"),
        tr("PLAY"),tr("WORD","noun"),tr("WORD","verb"),
        tr("FALLBACK"),tr("MISSING"),TranslationServer.translate("GREET"),TranslationServer.translate("EMPTY")]
    for n in [0,1,2,5,11,21,102,115]:
        rows.append(tr_n("COIN","COINS",n))
        rows.append(TranslationServer.translate_plural("FILE","FILES",n))
    return rows

func disable_list(value: bool):
    var list: HBoxContainer = $List
    list.auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED if value else Node.AUTO_TRANSLATE_MODE_INHERIT
"""
def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('common.csv',CSV),('menu.csv',RUSSIAN),
                      ('menu.fr.po',FRENCH),('view.tscn',SCENE),('view.gd',SCRIPT)]:
        (project/name).write_text(body,'utf-8')


def oracle(project,driver):
    with TemporaryDirectory(dir=HOME/'.work') as d:
        wd=Path(d)
        src=wd/'source'
        stage(project,src)
        import_assets(src,wd/'editor')
        (src/'__probe.gd').write_text(driver,'utf-8')
        invoke(STOCK,src,wd/'profile',['--script','res://__probe.gd','--quit-after','600'])
        return read(src/'.godot/probe.json')

NATIVE="""extends SceneTree

func _initialize():
    go.call_deferred()

func go():
    TranslationServer.set_locale("zh-Hans-CN")
    var page=load("res://view.tscn").instantiate()
    # The module has no host text measurer. Give Godot the same one-em CJK
    # advances and baked line metrics instead of relying on installed fonts.
    var label = page.get_node("List/Title")
    var font = label.get_theme_font("font")
    var size = label.get_theme_font_size("font_size")
    var fallback = FontFile.new()
    fallback.fixed_size = size
    fallback.set_cache_ascent(0, size, font.get_ascent(size))
    fallback.set_cache_descent(0, size, font.get_descent(size))
    for ch in "开始游戏你好更多名字":
        fallback.set_glyph_advance(0, size, ch.unicode_at(0), Vector2(size, 0))
    font.fallbacks = [fallback]
    root.add_child(page)
    var rows=[page.initial]
    for lang in ["zh-Hans-CN","fr-CA","ru-RU","en-US","de-DE","fr","off","on","zh-TW"]:
        if lang == "off" or lang == "on":
            page.disable_list(lang == "off")
        else:
            page.switch_to(lang)
        await process_frame
        await process_frame
        var list=page.get_node("List")
        var item=[page.messages()]
        for control in [list,list.get_child(0),list.get_child(1),list.get_child(2),page.get_node("Option"),page.get_node("Bar")]:
            var minimum=control.get_minimum_size()
            item.append([minimum.x,minimum.y,control.position.x,control.position.y,control.can_auto_translate()])
        item.append([list.get_child(0).text,list.get_child(1).text,page.get_node("Option").text,
            page.get_node("Bar").get_tab_title(0),page.get_node("Name").placeholder_text])
        rows.append(item)
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
JS="""
const game=pkg.createGame(undefined,undefined,{width:500,height:320,locale:'zh-Hans-CN'})
const page=pkg.entryNode(game.tree.root)
const [list,choice,bar,entry]=page.get_children()
const rows=[page.initial]
for(const lang of ['zh-Hans-CN','fr-CA','ru-RU','en-US','de-DE','fr','off','on','zh-TW']){
  if(lang==='off'||lang==='on')page.disable_list(lang==='off')
  else page.switch_to(lang)
  game.frame(1/60);game.frame(1/60)
  const item=[page.messages()]
  for(const c of [list,...list.get_children(),choice,bar]){
    const minimum=c.get_minimum_size()
    item.push([minimum.x,minimum.y,c.position.x,c.position.y,c.can_auto_translate()])
  }
  item.push([list.get_child(0).text,list.get_child(1).text,choice.text,bar.get_tab_title(0),entry.placeholder_text])
  rows.push(item)
}
console.log(JSON.stringify(rows))
"""

def spatial(work, expected):
    from cli import project_build
    project=work/'three-d'
    write(project)
    (project/'project.godot').write_text(PROJECT+'locale/test="zh-Hans-CN"\n','utf8')
    (project/'view.gd').write_text(SCRIPT.partition('func disable_list')[0].replace('extends Control','extends Node3D'),'utf8')
    (project/'view.tscn').write_text("""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Node3D"]
script = ExtResource("1")
[node name="Title" type="Label" parent="."]
text = "PLAY"
""",'utf8')
    out=work/'spatial'
    result=project_build(project,out,'module',renderer='webgl3d')
    assert result['status']=='built',result.get('issues')
    assert 'translation' in result['features']
    assert not {'dist/translation-data.js', 'dist/locale-rules.js'} & set(result['modules'])
    actual=replay(out/'payload/game.mjs',"""
const game=pkg.createGame().startGame()
const page=game.tree.current_scene
const rows=[page.initial]
for(const lang of ['zh-Hans-CN','fr-CA','ru-RU','en-US','de-DE','fr','zh-TW']){
  page.switch_to(lang)
  const title=page.get_node('Title')
  if(title.atr(title.text)!==page.tr('PLAY'))throw Error('UI translation changed')
  rows.push(page.messages())
}
console.log(JSON.stringify(rows))
""")
    compare(actual,[expected[0],*[expected[i][0] for i in (1,2,3,4,5,6,9)]])


def run(work):
    project=work/'project'
    write(project)
    module,ir,raw,records=compile_case(project,work/'out')
    assert 'translation' in {f['id'] for f in ir['features']}
    assert not {'dist/translation-data.js', 'dist/locale-rules.js'} & set(read(work/'out/report/modules.json'))
    font=ir['ui']['fonts'][0]
    assert font.get('dynamic')
    for value in ('Enter name','Commencer','монеты','pièces'):
        assert '|'+value in font['runs'],value
    expected=oracle(project,NATIVE)
    compare(replay(module,JS),expected)
    # Open Sans covers the Latin and Cyrillic catalogs. CJK falls back to
    # host fonts normally and needs a project font under a strict vocabulary.
    (project/'project.godot').write_text(PROJECT+'\n[gdmini]\nui_text="res://words.txt"\n','utf8')
    (project/'words.txt').write_text('PLAY\n','utf8')
    strict=deepcopy(raw)
    strict['project']['translation_catalog'].pop(1)
    linked,_,issues=link(project,strict,records)
    assert not issues,issues
    font=linked['ui']['fonts'][0]
    assert not font.get('dynamic') and '|монеты' in font['runs'] and '|pièces' in font['runs']
    try:
        link(project,raw,records)
    except Unsupported as error:
        assert error.issue['code']=='FONT_GLYPH',error.issue
    else:
        raise AssertionError('strict CJK text accepted by Open Sans')
    for code in ('TRANSLATION_REMAP','TRANSLATION_CATALOG','TRANSLATION_PLURAL'):
        bad=deepcopy(raw)
        config=bad['project']
        if code=='TRANSLATION_REMAP':
            config['translation_remaps']=True
        elif code=='TRANSLATION_CATALOG':
            config['translation_catalog'][0]['rows'][0][2]=[]
        else:
            config['translation_catalog'][-1]['rules']='nplurals=2; plural=call(n);'
        try:
            link(project,bad,records)
        except Unsupported as error:
            assert error.issue['code']==code,error.issue
        else:
            raise AssertionError(code+' accepted')
    print('PASS translated UI, strict glyphs, native plural and fallback results, disabled inheritance and diagnostics')
    spatial(work,expected)
    print('PASS spatial translation scripts and host locale override')


if __name__=='__main__':
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-locale-',dir=base) as tmp:
        run(Path(tmp))
