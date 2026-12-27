"""Validate Godot's optional object flags before linking portable value codecs."""
from source import check

FLAGS = {
    'JSON': {'from_native': 1, 'to_native': 1},
    'FileAccess': {'get_var': 0, 'store_var': 1},
    'Marshalls': {'variant_to_base64': 1, 'base64_to_variant': 1},
    'PacketPeer': {'get_var': 0, 'put_var': 1},
    'PackedByteArray': {'encode_var': 2, 'decode_var': 1, 'decode_var_size': 1, 'has_encoded_var': 1},
}
for peer in ('WebSocketPeer', 'MultiplayerPeer', 'OfflineMultiplayerPeer', 'WebSocketMultiplayerPeer',
             'WebRTCDataChannel', 'WebRTCMultiplayerPeer'):
    FLAGS[peer] = FLAGS['PacketPeer']


def check_data_call(owner, method, args, where):
    """Both compilers call this for statically resolved native/builtin methods.

    2D operands are IR dictionaries. The spatial emitter represents a literal
    false as a JSON token, distinct from arbitrary script expressions.
    """
    index = FLAGS.get(owner, {}).get(method)
    if index is None or len(args) <= index:
        return
    value = args[index]
    literal_false = value == 'false' or (isinstance(value, dict) and
        value.get('kind') == 'literal' and value.get('value') is False)
    check(literal_false, 'VARIANT_OBJECTS', where, owner + '.' + method,
          'only data values are supported, omit the final flag or pass false')
