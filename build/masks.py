"""CanvasItem alpha-mask diagnostics for statically known scene combinations."""
from source import check


def _reject_repeated_mask(node,props,loc):
    field={'Parallax2D':'repeat_size','ParallaxLayer':'motion_mirroring'}.get(node['type'])
    if not field:return
    size=props.get(field)
    if isinstance(size,dict) and size.get('k')=='Vector2':
        check(not any(v>0 for v in size['v']),'MASK_PARALLAX',loc,'clip_children',
              'a repeated mask would require multiple mask primitives')


def validate(node,by_path,reg):
    settings=dict(node['props'])
    if 'clip_children' not in settings or 'CanvasItem' not in reg.lineage(node['type']):
        return
    mode=settings['clip_children']
    loc=node['source']
    check(type(mode) is int and mode in (0,1,2),'MASK_MODE',loc,'clip_children')
    if not mode:
        return
    _reject_repeated_mask(node,settings,loc)
    check(not settings.get('y_sort_enabled'),'MASK_SORT',loc,'clip_children')
    check(not settings.get('material') and not settings.get('use_parent_material'),
          'MASK_MATERIAL',loc,'clip_children')
    first=True
    current=node
    while current['path']!='.':
        parent=by_path.get(current['path'].rpartition('/')[0])
        if not parent:
            break
        params=dict(parent['props'])
        if parent['type']=='SubViewport':
            check(not params.get('transparent_bg'),'MASK_TRANSPARENT',loc,'clip_children')
            break
        if 'CanvasItem' not in reg.lineage(parent['type']) or dict(current['props']).get('top_level'):
            break
        _reject_repeated_mask(parent,params,loc)
        check(not params.get('clip_children'),'MASK_NESTED',loc,'clip_children')
        check(not (first and params.get('y_sort_enabled')),'MASK_SORT',loc,'clip_children')
        first=False
        current=parent
