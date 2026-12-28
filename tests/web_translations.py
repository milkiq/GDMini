"""Dynamic language packs on both compilers, with the pinned ClassDB as oracle."""
import json
import os
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, compare, replay, oracle
from cli import project_build
from source import toolcheck


SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
'''

SCRIPT = '''extends Node

func rule(locale: String) -> String:
    return TranslationServer.get_plural_rules(locale)

func exercise():
    var rows := []
    TranslationServer.clear()
    TranslationServer.set_locale("fr")
    var book := Translation.new()
    book.set_locale("fr-FR")
    book.add_message("WALK", "Marcher")
    book.add_message("WALK", "Marche", "noun")
    var forms := PackedStringArray(["pomme", "pommes"])
    book.add_plural_message("APPLE", forms)
    forms[1] = "modified"
    rows.append([book.locale, book.get_message_count(), book.get_message_list(),
        book.get_translated_message_list(), book.get_message("WALK", "missing"),
        book.get_message("WALK", "noun"), book.get_plural_message("APPLE", "APPLES", 0)])
    TranslationServer.add_translation(book)
    TranslationServer.add_translation(book)
    var all := TranslationServer.get_translations()
    rows.append([TranslationServer.has_translation(book), all.size(), all[0] == book,
        TranslationServer.get_translation_object("fr") == book,
        TranslationServer.find_translations("fr", true).size(),
        TranslationServer.find_translations("fr", false).size(),
        TranslationServer.get_loaded_locales(), tr("WALK"), tr("WALK", "noun"),
        tr_n("APPLE", "APPLES", 1), tr_n("APPLE", "APPLES", 2)])
    all.clear()
    book.erase_message("WALK", "noun")
    book.add_message("WALK", "Se promener")
    rows.append([tr("WALK", "noun"), tr("WALK"), book.get_message_count()])
    book.locale = "ru"
    book.add_plural_message("COIN", PackedStringArray(["монета", "монеты", "монет"]), "shop")
    rows.append([tr("WALK"), TranslationServer.get_loaded_locales(), book.get_locale()])
    TranslationServer.set_locale("ru-RU")
    for n in [0,1,2,5,11,21,22,25,103]:
        rows.append([n, tr_n("COIN", "COINS", n, "shop")])
    book.set_plural_rules_override("nplurals=3; plural=(n == 1 ? 0 : (n == 2 ? 1 : 2));")
    rows.append([book.plural_rules_override, tr_n("COIN", "COINS", 22, "shop")])
    book.plural_rules_override = ""
    rows.append([book.get_plural_rules_override(), tr_n("COIN", "COINS", 22, "shop")])
    var extra := Translation.new()
    extra.locale = "ru"
    extra.add_message("WALK", "Идти")
    TranslationServer.add_translation(extra)
    rows.append([tr("WALK"), TranslationServer.get_translations().size(),
        TranslationServer.has_translation_for_locale("ru", true)])
    TranslationServer.remove_translation(extra)
    rows.append([tr("WALK"), TranslationServer.has_translation(extra)])
    TranslationServer.clear()
    rows.append([tr("WALK"), TranslationServer.get_translations().size()])
    return rows
'''

NATIVE = r'''extends SceneTree

func _initialize():
    call_deferred("go")

func go():
    var page = load("res://main.tscn").instantiate()
    root.add_child(page)
    var rules = {}
    for lang in TranslationServer.get_all_languages():
        rules[lang] = page.rule(lang)
    for locale in ["pt_BR","pt-BR","zh_Hant_TW","fr-CA","xx"]:
        rules[locale] = page.rule(locale)
    var out := FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    # Godot leaves the gettext context separator unescaped in JSON.
    out.store_string(JSON.stringify([page.exercise(), rules]).replace(String.chr(4), "\\u0004"))
    out.close()
    quit()
'''

DRIVER = '''
const spatial=!pkg.entryNode,game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const root=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
const locales=JSON.parse(process.argv[1])
const rules=Object.fromEntries(locales.map(name=>[name,root.rule(name)]))
console.log(JSON.stringify([root.exercise(),rules]))
'''


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text(SCENE, 'utf8')
    (project / 'main.gd').write_text(SCRIPT, 'utf8')
    expected = oracle(project, NATIVE)
    assert expected[0][0][0] == 'fr_FR' and len(expected[1]) >= 600, expected[0]
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'runtime_translations' in result['features'], result['features']
        assert {'dist/translation-data.js', 'dist/locale-rules.js'} <= set(result['modules'])
        actual = replay(dest / 'payload/game.mjs', DRIVER, [json.dumps(list(expected[1]))])
        compare(actual, expected, renderer)
        print(f'PASS {renderer} {len(expected[0])} dynamic translation samples and {len(expected[1])} plural rules')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME / '.work', prefix='web-translations-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
