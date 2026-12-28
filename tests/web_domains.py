"""Named translation domains, inherited node overrides and 4.8 translation previews."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, compare, oracle, replay
from web_preloader import DRIVER, NATIVE
from cli import project_build
from source import toolcheck

MAIN = '''extends Node

func exercise():
    var rows := []
    TranslationServer.set_locale("en")
    var base := Translation.new()
    base.locale = "en"
    base.add_message("KEY", "Main")
    TranslationServer.add_translation(base)
    var menu := Translation.new()
    menu.locale = "en"
    menu.add_message("KEY", "Play")
    menu.add_message("KEY", "Reroll", "alt")
    menu.add_plural_message("BOX", PackedStringArray(["Box", "Boxes"]))
    var fr := Translation.new()
    fr.locale = "fr"
    fr.add_message("KEY", "Jouer")
    var main := TranslationServer.get_or_add_domain(&"")
    rows.append([TranslationServer.has_domain(&""), TranslationServer.has_domain(&"menu"),
        main.has_translation(base), main.translate("KEY"), main.get_translations().size()])
    var domain := TranslationServer.get_or_add_domain(&"menu")
    domain.add_translation(menu)
    domain.add_translation(fr)
    var separate := TranslationDomain.new()
    separate.add_translation(fr)
    rows.append([domain is TranslationDomain, domain == TranslationServer.get_or_add_domain(&"menu"),
        domain.has_translation_for_locale("fr_CA", false), domain.has_translation_for_locale("fr_CA", true),
        domain.find_translations("en_GB", false).size(), domain.get_translation_object("fr") == fr,
        domain.get_translations().size(), TranslationServer.has_translation(menu)])
    var child := $Child
    var leaf := $Child/Leaf
    set_translation_domain(&"menu")
    rows.append([get_translation_domain(), leaf.get_translation_domain(), tr("KEY"), leaf.tr("KEY", "alt"),
        leaf.atr("KEY"), leaf.tr_n("BOX", "BOXES", 3), separate.translate("KEY")])
    child.set_translation_domain(&"")
    rows.append([leaf.get_translation_domain(), leaf.tr("KEY"), tr("KEY"), TranslationServer.translate("KEY")])
    child.set_translation_domain_inherited()
    domain.set_locale_override("fr-CA")
    rows.append([domain.get_locale_override(), leaf.tr("KEY"), domain.translate_plural("BOX", "BOXES", 2),
        TranslationServer.get_locale(), separate.translate("KEY")])
    domain.enabled = false
    rows.append([domain.is_enabled(), leaf.tr("KEY"), domain.translate_plural("BOX", "BOXES", 2)])
    domain.set_enabled(true)
    domain.set_locale_override("")
    TranslationServer.set_locale("fr")
    rows.append([domain.get_locale_override(), leaf.tr("KEY"), separate.translate("KEY"), TranslationServer.translate("KEY")])
    domain.remove_translation(fr)
    rows.append([leaf.tr("KEY"), domain.has_translation(fr), domain.find_translations("fr", true).size()])
    TranslationServer.remove_domain(&"menu")
    rows.append([TranslationServer.has_domain(&"menu"), domain.translate("KEY"), leaf.tr("KEY"),
        TranslationServer.has_domain(&"menu"), domain == TranslationServer.get_or_add_domain(&"menu")])
    separate.clear()
    rows.append([separate.get_translations().size(), separate.translate("KEY")])
    var sample := "Aeo %s %03d %f Ω"
    rows.append([domain.pseudolocalize("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"),
        TranslationServer.pseudolocalize(sample), TranslationServer.is_pseudolocalization_enabled()])
    domain.pseudolocalization_enabled = true
    domain.set_pseudolocalization_double_vowels_enabled(true)
    domain.pseudolocalization_expansion_ratio = 0.5
    domain.pseudolocalization_prefix = "<"
    domain.set_pseudolocalization_suffix(">")
    rows.append([domain.pseudolocalize(sample), domain.translate("KEY"), domain.translate_plural("BOX", "BOXES", 2),
        domain.is_pseudolocalization_double_vowels_enabled(), domain.get_pseudolocalization_expansion_ratio(),
        domain.get_pseudolocalization_prefix(), domain.pseudolocalization_suffix])
    domain.pseudolocalization_fake_bidi_enabled = true
    rows.append([domain.pseudolocalize("First %s\\nSecond %d"), domain.pseudolocalize("")])
    domain.pseudolocalization_override_enabled = true
    rows.append([domain.pseudolocalize(sample)])
    domain.set_pseudolocalization_skip_placeholders_enabled(false)
    rows.append([domain.pseudolocalize(sample)])
    TranslationServer.pseudolocalization_enabled = true
    main.pseudolocalization_prefix = "NEW"
    rows.append([TranslationServer.translate("KEY"), TranslationServer.is_pseudolocalization_enabled()])
    TranslationServer.reload_pseudolocalization()
    rows.append([TranslationServer.translate("KEY"), main.pseudolocalization_enabled])
    TranslationServer.set_pseudolocalization_enabled(false)
    return rows
'''


def fixture(project):
    project.mkdir()
    config = (TESTS / 'web_services/project.godot').read_text('utf8')
    config += '''
[internationalization]
locale/fallback="en"
pseudolocalization/prefix="{"
pseudolocalization/suffix="}"
pseudolocalization/double_vowels=true
'''
    (project / 'project.godot').write_text(config, 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')
    (project / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Main" type="Node"]
script = ExtResource("1")
[node name="Child" type="Node" parent="."]
[node name="Leaf" type="Node" parent="Child"]
''', 'utf8')


def run(work):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, NATIVE)
    assert expected[0] == [True, False, True, 'Main', 1], expected
    assert expected[2][:4] == ['menu', 'menu', 'Play', 'Reroll'], expected
    for renderer in ('webgl2', 'webgl3d'):
        out = work / renderer
        result = project_build(project, out, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'dist/pseudolocalization.js' in result['modules'], result['modules']
        compare(replay(out / 'payload/game.mjs', DRIVER), expected, renderer)
        print('PASS', renderer, len(expected), 'domains, locale overrides and translation previews')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME / '.work', prefix='web-domains-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
