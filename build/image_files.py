"""Preserve source image bytes, or extract the stock reader's offline raster."""
import base64
import binascii
import math
import struct
from source import check,sha


def pixel_format(data):
    """Uncompressed CPU format of the source image, for linked readback."""
    if data.startswith(b'\xff\xd8'):
        return 4
    check(len(data)>=26,'TEXTURE','image','missing PNG color type')
    color_type=data[25]
    if color_type in (0,2,3):
        if b'tRNS' in data[8:data.find(b'IDAT')]:
            return 1 if color_type==0 else 5
        return 0 if color_type==0 else 4
    return 1 if color_type==4 else 5


def image_arguments(method,args,where):
    """Reject unsupported constants before a game can reach the upload path."""
    def bounded(index,low,high,code,detail):
        if len(args)>index and args[index]['kind']=='literal':
            value=args[index].get('value')
            check(type(value) is int and low<=value<=high,code,where,'Image.'+method,detail)
    if method in ('create','create_empty','create_from_data','set_data','resize','crop'):
        for i in (0,1):
            bounded(i,1,16384,'IMAGE_SIZE','image dimensions must be in 1..16384')
    if method in ('create','create_empty','create_from_data','set_data','convert'):
        bounded(0 if method=='convert' else 3,0,15,'IMAGE_FORMAT','expected L8 through RGBAH')
    if method in ('resize','resize_to_po2'):
        bounded(2 if method=='resize' else 1,0,4,'IMAGE_SCALE','invalid interpolation')
    if method=='generate_mipmaps' and len(args)>1 and args[1]['kind']=='literal':
        check(not args[1]['value'],'IMAGE_MIPMAP',where,method,'alpha coverage preservation')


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
    check(meta.get('repeat',0) in (0,1,2,3),'TEXTURE',res,'unsupported repeat mode')
    generated=meta.get('generated')
    if 'portable' in meta:
        info=meta['portable']
        check(isinstance(info,dict) and set(info)=={'format','mode','override'} and
              type(info['mode']) is int and info['mode'] in range(7) and
              type(info['format']) is int and info['format']>=0 and
              isinstance(info['override'],list) and len(info['override'])==2 and
              all(type(n) in (int,float) and math.isfinite(n) for n in info['override']) and
              isinstance(generated,dict) and generated.get('kind')=='portable',
              'TEXTURE',res,'invalid portable texture metadata')
    if generated is not None:
        check(isinstance(generated,dict) and generated.get('kind') in ('svg','webp','gradient','diffuse','noise','canvas','portable'),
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
