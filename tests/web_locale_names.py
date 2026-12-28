"""All published language, script and territory names plus all nine numeral systems."""
from pathlib import Path
import os
import shutil
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, compare, oracle, replay
from web_preloader import DRIVER, NATIVE
from cli import project_build
from source import toolcheck

MAIN = '''extends Node

func exercise():
    var rows := []
    var languages := TranslationServer.get_all_languages()
    var scripts := TranslationServer.get_all_scripts()
    var countries := TranslationServer.get_all_countries()
    rows.append([languages.size(), scripts.size(), countries.size()])
    for lang in languages:
        rows.append([lang, TranslationServer.get_language_name(lang)])
    for code in scripts:
        rows.append([code, TranslationServer.get_script_name(code)])
    for country in countries:
        rows.append([country, TranslationServer.get_country_name(country)])
    languages.clear()
    rows.append([TranslationServer.get_all_languages().size(), TranslationServer.get_script_name("__proto__"),
        TranslationServer.get_language_name("constructor"), TranslationServer.get_country_name("toString")])
    for locale: String in ["zh_Hant_TW", "zh-CN", "sr@latin", "az_Arab_IR", "ca_ES_valencia", "ca@valencia",
            "tt_RU_iqtelif", "es_ES_tradnl", "en_UK", "C", "in_ID", "xx_Fake_ZZ", "fr-CA", "unknown"]:
        rows.append([locale, TranslationServer.get_locale_name(locale), TranslationServer.standardize_locale(locale),
            TranslationServer.standardize_locale(locale, true), TranslationServer.compare_locales(locale, "ca_ES")])
    for locale: String in ["ar", "ar_EG", "ckb", "fa", "ur_IN", "bn", "ne", "mr", "bo", "dz", "sat_IN",
            "my", "ccp", "ff_Adlm_SN", "ff", "fr", "xx", "ar-EG", "xyz"]:
        var text := TranslationServer.format_number("-1,234.500e+6789 E", locale)
        rows.append([locale, text, TranslationServer.parse_number(text, locale), TranslationServer.get_percent_sign(locale)])
    return rows
'''


def fixture(project):
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Main" type="Node"]
script = ExtResource("1")
''', 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')


def run(work):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, NATIVE)
    assert min(expected[0]) > 150 and len(expected) > 1000, expected[0]
    for renderer in ('webgl2', 'webgl3d'):
        out = work / renderer
        result = project_build(project, out, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert {'dist/locale-names.js', 'dist/locale-numerals.js'} <= set(result['modules'])
        assert 'dist/pseudolocalization.js' not in result['modules']
        compare(replay(out / 'payload/game.mjs', DRIVER), expected, renderer)
        print('PASS', renderer, len(expected), 'language, script, territory and number checks', expected[0])


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME / '.work', prefix='web-locale-names-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
