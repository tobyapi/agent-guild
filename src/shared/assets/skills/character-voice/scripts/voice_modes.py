"""Search the style catalog or print a prompt for selected styles."""

import argparse
import json
from pathlib import Path
import unicodedata


REFERENCES = Path(__file__).resolve().parents[1] / 'references'
GROUPS = {'structure': '組み立て', 'rhetoric': 'ことばの技', 'performance': '演出'}


def load_modes():
    return json.loads((REFERENCES / 'catalog.json').read_text(encoding='utf-8'))['modes']


def normalized(value):
    return unicodedata.normalize('NFKC', value).strip().casefold()


def find_modes(modes, query):
    needle = normalized(query)
    return [mode for mode in modes if needle in normalized(' '.join([
        mode['title'], *mode['aliases'], GROUPS[mode['group']], mode['usage']
    ]))]


def select_modes(modes, names):
    by_name = {normalized(name): mode for mode in modes for name in (mode['id'], mode['title'], *mode['aliases'])}
    selected = []
    for name in names:
        mode = by_name.get(normalized(name))
        if mode is None:
            raise ValueError(f'Unknown style: {name}')
        if mode not in selected:
            selected.append(mode)
    if sum(mode['group'] == 'structure' for mode in selected) > 1:
        raise ValueError('Choose up to one structure style.')
    return selected


def build_prompt(character, selected, surface):
    common = (REFERENCES / 'runtime.md').read_text(encoding='utf-8').strip()
    sections = [f'# キャラクター会話の指定\n\nキャラクター設定：{character}', common]
    if selected:
        sections.append('選んだ文体を毎回すべて使い、語彙や構文で特徴が分かるようにする。')
        for mode in selected:
            card = (REFERENCES / mode['card']).read_text(encoding='utf-8')
            operation = card.split('## 会話で実行する操作\n', 1)[1].split('\n## ', 1)[0].strip()
            sections.append(f"### {mode['title']}\n\n{operation}")
        if surface == 'agent-guild':
            sections.append((REFERENCES / 'appearance.md').read_text(encoding='utf-8').strip())
    else:
        sections.append('基本の性格・口調で答える。')
    return '\n\n'.join(sections) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    listing = commands.add_parser('list', help='Search by title, alias, group, or use.')
    listing.add_argument('query', nargs='?', default='')
    listing.add_argument('--json', action='store_true')
    prompt = commands.add_parser('prompt', help='Print the instructions for the selected styles.')
    prompt.add_argument('--character', default='既に指定されたキャラクターの設定を維持する。')
    prompt.add_argument('--style', action='append', default=[], help='Style title or ID. May be repeated.')
    prompt.add_argument('--surface', choices=['plain', 'agent-guild'], default='plain')
    args = parser.parse_args()
    catalog = load_modes()
    if args.command == 'list':
        modes = find_modes(catalog, args.query)
        if args.json:
            print(json.dumps(modes, ensure_ascii=False, indent=2))
        else:
            for mode in modes:
                print(f"{mode['title']} [{GROUPS[mode['group']]}] — {' / '.join(mode['aliases'])}")
    else:
        try:
            selected = select_modes(catalog, args.style)
        except ValueError as error:
            prompt.error(str(error))
        print(build_prompt(args.character, selected, args.surface), end='')


if __name__ == '__main__':
    import sys

    sys.stdout.reconfigure(encoding='utf-8')
    main()
