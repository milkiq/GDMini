"""Link project translation tables and compile gettext rules to data, never code."""
import re
from source import check


def plural_expression(source, path):
    # The only variable in a gettext plural rule is n. Compile the expression
    # into a small tree once at export so a game never parses or executes text.
    source = source.strip() or 'nplurals=2; plural=(n != 1);'
    rule = re.fullmatch(r'(?:Plural-Forms:\s*)?nplurals\s*=\s*([0-9]{1,2})\s*;\s*plural\s*=\s*([^;]+);?\s*',
                        source, flags=re.I)
    def require(valid):
        check(valid, 'TRANSLATION_PLURAL', path, 'invalid or unsupported plural expression')
    require(len(source) <= 4096 and rule and 1 <= int(rule[1]) <= 64)
    tokens = re.findall(r'[0-9]+|\|\||&&|!=|==|<=|>=|\S', rule[2])
    require(0 < len(tokens) <= 512)
    tokens.append('')
    pos = 0
    prec = {'||':1, '&&':2, '==':3, '!=':3, '<':4, '<=':4, '>':4, '>=':4,
            '+':5, '-':5, '*':6, '/':6, '%':6}

    def read(level=0, depth=0):
        nonlocal pos
        require(depth < 64)
        first = tokens[pos]
        pos += 1
        if first == '(':
            left = read(0, depth + 1)
            require(tokens[pos] == ')')
            pos += 1
        elif first in ('!', '-', '+'):
            left = [first, read(7, depth + 1)]
        elif first == 'n':
            left = 'n'
        else:
            require(first.isascii() and first.isdigit() and len(first) <= 10)
            left = int(first)
        while (rank := prec.get(tokens[pos], -1)) >= level:
            op = tokens[pos]
            pos += 1
            left = [op, left, read(rank + 1, depth + 1)]
        if not level and tokens[pos] == '?':
            pos += 1
            yes = read(0, depth + 1)
            require(tokens[pos] == ':')
            pos += 1
            left = ['?', left, yes, read(0, depth + 1)]
        return left

    expression = read()
    require(pos == len(tokens) - 1)
    return expression


def link_catalog(config, reg=None):
    where = 'project.godot'
    check(not config.get('translation_remaps'), 'TRANSLATION_REMAP', where,
          'internationalization/locale/translation_remaps', 'locale-specific asset remaps are unsupported')
    rows = config.pop('translation_catalog', [])
    check(type(rows) is list, 'TRANSLATION_CATALOG', where, 'internationalization/locale/translations',
          'expected a project .po, .mo or imported .translation with accessible keys: ' + str(rows)[:200])
    if not rows:
        return
    if reg is not None:
        reg.feature('translation', where)
    config['translations'] = []
    for item in rows:
        check(type(item) is dict and type(item.get('path')) is str and type(item.get('locale')) is str
              and type(item.get('rows')) is list and type(item.get('compressed')) is bool
              and type(item.get('rules')) is str, 'TRANSLATION_CATALOG', where, 'malformed catalog')
        path, locale = item['path'], item['locale']
        check(path.startswith(('res://','uid://')) and '..' not in path.split('/') and '\\' not in path
              and locale and len(locale) <= 80, 'TRANSLATION_CATALOG', where, path)
        seen = set()
        table = []
        for row in item['rows']:
            check(type(row) is list and len(row) == 3 and type(row[0]) is str and type(row[1]) is str
                  and all('\x04' not in part for part in row[:2]) and tuple(row[:2]) not in seen
                  and type(row[2]) is list and row[2] and all(type(v) is str for v in row[2]),
                  'TRANSLATION_CATALOG', path, 'malformed or duplicate translation')
            context, key, forms = row
            seen.add((context,key))
            check(not item['compressed'] or not context and len(forms) == 1,
                  'TRANSLATION_CATALOG', path, 'compressed tables have no context or plural forms')
            table.append([context + '\x04' + key if context else key, forms[0] if len(forms)==1 else forms])
        catalog = dict(path=path, locale=locale, messages=table)
        if not item['compressed']:
            catalog['rule'] = plural_expression(item['rules'],path)
            if item['rules']:
                catalog['override'] = item['rules']
        config['translations'].append(catalog)
