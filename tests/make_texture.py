"""A deterministic three-channel PNG byte fixture for resource loading tests."""
from pathlib import Path
import struct,zlib
def chunk(name,body):
    return struct.pack('>I',len(body))+name+body+struct.pack('>I',zlib.crc32(name+body))
def test_png():
    header=struct.pack('>IIBBBBB',16,16,8,2,0,0,0)
    raw=b''.join(b'\0'+b''.join(bytes([30+10*x,160+2*y,166]) for x in range(16)) for y in range(16))
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',header)+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')
if __name__=='__main__':(Path(__file__).parent/'textures/shared.png').write_bytes(test_png())
