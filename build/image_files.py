"""Preserve source image bytes, or extract the stock reader's offline raster."""
import base64
import binascii
import struct
from source import check,sha


def jpeg_size(data):
    # Walk segment lengths up to the frame header. Do not decode pixel data
    # twice. Reject truncated headers and arbitrary bytes named ".jpg".
    if not data.startswith(b'\xff\xd8'):return None
    pos=2
    while pos+4<=len(data):
        if data[pos]!=255:return None
        while pos<len(data) and data[pos]==255:pos+=1
        if pos+3>len(data):return None
        marker=data[pos];pos+=1
        if marker in (0xda,0xd9):return None
        size=int.from_bytes(data[pos:pos+2],'big')
        if size<2 or pos+size>len(data):return None
        if marker in (0xc0,0xc1,0xc2) and size>=8:
            precision,h,w,channels=struct.unpack_from('>BHHB',data,pos+2)
            return (w,h) if precision==8 and channels in (1,3) else None
        pos+=size
    return None


def texture(project,res,meta):
    check(meta.get('repeat',0) in (0,1,2),'TEXTURE',res,'unsupported repeat mode')
    generated=meta.get('generated')
    if generated is not None:
        check(isinstance(generated,dict) and generated.get('kind') in ('svg','webp','gradient','diffuse','noise'),
              'TEXTURE',res,'unknown generated image')
    if generated and generated['kind']!='diffuse':
        try:data=base64.b64decode(generated.get('png',''),validate=True)
        except (TypeError,ValueError,binascii.Error):data=b''
        check(data.endswith(b'IEND\xaeB\x60\x82'),'TEXTURE',res,'invalid generated PNG')
        suffix='.png'
    else:
        path=generated.get('path') if generated else res
        check(isinstance(path,str) and path.startswith('res://'),'ASSET_PATH',res,'image')
        source=(project/path[6:]).resolve()
        check(source.is_relative_to(project.resolve()) and source.is_file(),'ASSET_PATH',res,'image')
        data=source.read_bytes()
        suffix=source.suffix.lower()
    if suffix in ('.jpg','.jpeg'):
        size=jpeg_size(data)
        suffix='.jpg'
    else:
        size=(struct.unpack('>II',data[16:24]) if suffix=='.png' and len(data)>=24 and
              data.startswith(b'\x89PNG\r\n\x1a\n') else None)
    check(size==(meta['width'],meta['height']),'TEXTURE',res,'raw '+suffix+' dimensions or format')
    return 'assets/'+sha(data)+suffix,data
