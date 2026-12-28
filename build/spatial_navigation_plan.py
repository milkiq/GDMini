"""Link baked 3D navigation separately from rendering, curves and physics."""
from source import Unsupported


NAVIGATION_SETTINGS = {
    'navigation/3d/default_up': 'Vector3',
    'navigation/3d/default_cell_size': 'float',
    'navigation/3d/default_cell_height': 'float',
    'navigation/3d/merge_rasterizer_cell_scale': 'float',
    'navigation/3d/use_edge_connections': 'bool',
    'navigation/3d/default_edge_connection_margin': 'float',
    'navigation/3d/default_link_connection_radius': 'float',
    'navigation/world/map_use_async_iterations': 'bool',
    'navigation/world/region_use_async_iterations': 'bool',
}
BAKING_METHODS = {
    'region_bake_navigation_mesh', 'parse_source_geometry_data', 'bake_from_source_geometry_data',
    'bake_from_source_geometry_data_async', 'source_geometry_parser_create', 'source_geometry_parser_set_callback',
}
AGENT_QUERIES = {'agent_get_map', 'agent_is_map_changed', 'agent_get_velocity', 'agent_get_position'}
MOTION_PROPERTIES = {
    'avoidance_enabled', 'velocity', 'height', 'radius', 'max_speed', 'neighbor_distance', 'max_neighbors',
    'time_horizon_agents', 'time_horizon_obstacles', 'use_3d_avoidance', 'keep_y_velocity', 'avoidance_layers',
    'avoidance_mask', 'avoidance_priority', 'avoidance_layer_value', 'avoidance_mask_value',
}
MOTION_MEMBERS = {prefix + name for name in MOTION_PROPERTIES for prefix in ('', 'get_', 'set_')} | {
    'velocity_computed', 'set_velocity_forced', 'agent_get_velocity', 'agent_get_position',
}


def unsupported_agent(path, name):
    raise Unsupported('SPATIAL_NAVIGATION', path, 'NavigationAgent3D.' + name,
                      'Use planar avoidance between agents on baked navigation meshes. '
                      'Volumetric avoidance and debug drawing are unavailable.')


def capture_navigation_settings(scene):
    scene['navigationSettings'] = {
        key.rsplit('/', 1)[1].removeprefix('default_'): value
        for key, _, value, _ in scene.get('publicSettings', ()) if key in NAVIGATION_SETTINGS
    }


def navigation_plan(config, scene, scenes, compiler, natives):
    # A World3D retrieved solely for a map should not pull in collision bodies,
    # shape casts or the direct space state. Preserve physics for dynamic access.
    server = 'NavigationServer3D' in compiler.singletons
    names = {key.rpartition('.')[2] for key in compiler.bindings}
    names.update(name for _, name in compiler.value_calls)
    agents = {key.rpartition('.')[2] for key in compiler.bindings
              if key.startswith(('NavigationAgent3D.', 'NavigationServer3D.agent_'))}
    if any(key.startswith('NavigationServer3D.link_') for key in compiler.bindings):
        natives.add('NavigationLink3D')
    for path, _, events in compiler.rows:
        constants = {}
        for event in events:
            op = event['op']
            if op in ('add_or_get_constant', 'add_local_constant'):
                constants[event['out']] = event['constant'].get('v')
            for name in (event.get('name'), event.get('function_name'), event.get('constant', {}).get('v')):
                if isinstance(name, str):
                    names.add(name)
            if op in ('write_set_named', 'write_get_named', 'write_set_member', 'write_get_member'):
                field = event.get('name', '')
                address = event.get('target' if op == 'write_set_named' else 'source')
                receiver = address.get('t') if isinstance(address, dict) else None
                if op.endswith('_member'):
                    receiver = scene.get('scripts', {}).get(path, {}).get('base')
                if receiver in ('NavigationAgent3D', 'Object', 'Variant', None):
                    agents.add(field)
                if receiver == 'NavigationAgent3D':
                    if field.startswith('debug_'):
                        unsupported_agent(path, field)
                    value = event.get('value' if op == 'write_set_member' else 'source', {})
                    if (op.startswith('write_set') and field == 'use_3d_avoidance' and
                            value.get('m') == 'const' and constants.get(value['i']) is True):
                        unsupported_agent(path, field)
            if not op.startswith('write_call'):
                continue
            method = event.get('method')
            base = event.get('base')
            owner = method.get('class') if isinstance(method, dict) else base.get('t') if isinstance(base, dict) else None
            name = method.get('name') if isinstance(method, dict) else method or event.get('function_name')
            if not isinstance(name, str):
                continue
            names.add(name)
            if server and owner in ('Object', 'Variant') and (name in BAKING_METHODS or
                                                              name.startswith(('agent_', 'link_', 'obstacle_'))):
                owner = 'NavigationServer3D'
            if owner in ('NavigationAgent3D', 'NavigationServer3D', 'Variant', 'Object'):
                agents.add(name)
            if owner == 'NavigationAgent3D':
                args = event.get('arguments', [])
                if (name.startswith(('set_debug_', 'get_debug_')) or name == 'set_use_3d_avoidance' and
                        args and args[0].get('m') == 'const' and constants.get(args[0]['i']) is True):
                    unsupported_agent(path, name)
            if owner == 'NavigationRegion3D' and name == 'bake_navigation_mesh' or (
                    owner == 'NavigationServer3D' and name in BAKING_METHODS):
                raise Unsupported('SPATIAL_NAVIGATION', path, owner + '.' + name,
                                  'Runtime navigation baking requires Recast. Supply a baked NavigationMesh.')
            if owner == 'NavigationServer3D' and name.startswith('link_'):
                natives.add('NavigationLink3D')
            if owner == 'NavigationServer3D' and name not in AGENT_QUERIES and (
                    name.startswith(('agent_', 'obstacle_')) or
                    name in ('get_process_info', 'get_debug_enabled', 'set_debug_enabled')):
                raise Unsupported('SPATIAL_NAVIGATION', path, owner + '.' + name,
                                  'Use baked regions, path queries and NavigationAgent3D nodes.')
    if server and agents.intersection(AGENT_QUERIES):
        natives.add('NavigationAgent3D')
    if 'NavigationAgent3D' in natives:
        natives.add('NavigationPathQueryResult3D')
        for spec in scenes.values():
            for node in spec['nodes']:
                if node['type'] != 'NavigationAgent3D':
                    continue
                for key, value in node['props']:
                    if value and (key == 'use_3d_avoidance' or key.startswith('debug_')):
                        unsupported_agent(node['source'], key)
                    agents.add(key)
        if agents.intersection(MOTION_MEMBERS):
            config['navigation_avoidance3d'] = True
    if not (natives.intersection({'NavigationAgent3D', 'NavigationLink3D', 'NavigationRegion3D', 'NavigationPathQueryParameters3D',
                                  'NavigationPathQueryResult3D'}) or
            server or
            names.intersection({'get_navigation_map', 'set_navigation_map', 'navigation_map'}) or
            'GridMap' in natives and (names.intersection({'set_bake_navigation', 'bake_navigation'}) or
                                     any(key == 'bake_navigation' and value for spec in scenes.values()
                                         for node in spec['nodes'] if node['type'] == 'GridMap'
                                         for key, value in node['props']))):
        return False
    config['navigation3d'] = scene.get('navigationSettings', {})
    natives.add('World3D')
    return not names.intersection({'get_space', 'get_direct_space_state', 'space', 'direct_space_state'})
