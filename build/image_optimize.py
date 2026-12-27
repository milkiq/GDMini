"""Optional texture delivery encodings. Never touch source files or geometry.

Opt-in WebP retains original geometry and alpha. Hosts without WebP support
can keep the ordinary JPEG/PNG profile. The report measures decoded errors
so the project can choose its delivery quality.
"""
from collections import defaultdict
from io import BytesIO
from source import check,sha


def validate_image_options(options):
    check(type(options) is dict and set(options)<={'jpeg_quality','webp_quality','rgb_bits','min_bytes'},
          'IMAGE_OPTIMIZE_OPTIONS','media.images','expected webp_quality, jpeg_quality, rgb_bits or min_bytes')
    check('webp_quality' not in options or not {'jpeg_quality','rgb_bits'} & set(options),
          'IMAGE_OPTIMIZE_OPTIONS','media.images','choose WebP or JPEG/PNG encoding')
    for key,low,high in (('webp_quality',50,100),('jpeg_quality',50,100),('rgb_bits',4,8),('min_bytes',0,2**31-1)):
        if key in options:
            check(type(options[key]) is int and low<=options[key]<=high,'IMAGE_OPTIMIZE_OPTIONS',
                  'media.images.'+key,'expected integer in '+str((low,high)))


def _encode(data,options,where,size):
    try:
        from PIL import Image,ImageChops,ImageStat
    except ImportError:
        check(False,'IMAGE_OPTIMIZE_TOOL',where,'install Pillow to enable optional delivery image encoding')
    with Image.open(BytesIO(data)) as source:
        check(source.size==size and source.format in ('JPEG','PNG') and not getattr(source,'is_animated',False),
              'IMAGE_OPTIMIZE_INPUT',where,'expected a still texture of the linked dimensions')
        icc=source.info.get('icc_profile')
        if source.getexif().get(274,1)!=1 or (icc and source.mode not in ('RGB','RGBA')):
            return None,'embedded orientation or non-RGB colour profile'
        image=source.convert('RGBA')
    alpha=image.getchannel('A')
    opaque=alpha.getextrema()==(255,255)
    buffer=BytesIO()
    if options.get('webp_quality'):
        from PIL import features
        check(features.check('webp'),'IMAGE_OPTIMIZE_TOOL',where,'Pillow must include WebP support')
        suffix='.webp'
        # WebP's alpha stream is lossless. Check the decoded result below
        # before replacing the delivery blob, including for cut-out sprites.
        (image.convert('RGB') if opaque else image).save(buffer,format='WEBP',
            quality=options['webp_quality'],method=5,alpha_quality=100,exact=True,icc_profile=icc or b'')
        codec='webp'
    elif opaque and options.get('jpeg_quality'):
        suffix='.jpg'
        # 4:4:4 protects chroma boundaries in UI art. No EXIF transforms,
        # mipmaps, trimming, alpha conversion, resizing or progressive scans.
        image.convert('RGB').save(buffer,format='JPEG',quality=options['jpeg_quality'],
                                  subsampling=0,optimize=True,progressive=False,icc_profile=icc)
        codec='jpeg444'
    elif 'rgb_bits' in options and data.startswith(b'\x89PNG'):
        suffix='.png'
        bits=options['rgb_bits']
        steps=(1<<bits)-1
        lut=[round(round(x*steps/255)*255/steps) for x in range(256)]
        target=image.point(lut*3+list(range(256)))
        if opaque:target=target.convert('RGB')
        target.save(buffer,format='PNG',compress_level=9,icc_profile=icc)
        codec='png'+str(bits)
    else:
        return None,'no applicable delivery codec'
    blob=buffer.getvalue()
    if len(blob)>=len(data):return None,'original is smaller'
    with Image.open(BytesIO(blob)) as result:
        check(result.size==size,'IMAGE_OPTIMIZE_OUTPUT',where,'dimension drift')
        check(result.info.get('icc_profile')==icc,'IMAGE_OPTIMIZE_OUTPUT',where,'colour profile drift')
        decoded=result.convert('RGBA')
        check(not ImageChops.difference(alpha,decoded.getchannel('A')).getbbox(),
              'IMAGE_OPTIMIZE_OUTPUT',where,'alpha changed')
        diff=ImageChops.difference(image.convert('RGB'),decoded.convert('RGB'))
        peak=max(x[1] for x in diff.getextrema())
        mae=round(sum(ImageStat.Stat(diff).mean)/3,6)
    return (blob,suffix,dict(codec=codec,max_rgb_delta=peak,mean_rgb_delta=mae,alpha_delta=0)),'smaller encoding'


def optimize_images(ir,files,options):
    validate_image_options(options)
    if not options:return []
    sources=defaultdict(list)
    for path,texture in ir.get('textures',{}).items():sources[texture['asset']].append(path)
    protected=set(ir.get('ui',{}).get('images',()))
    for font in ir.get('ui',{}).get('fonts',()):protected.update(font.get('pages',()))
    rows=[];changes={};outputs={}
    for key,paths in sorted(sources.items()):
        check(key in files,'IMAGE_OPTIMIZE_INPUT',key,'missing linked image')
        data=files[key]
        sizes={(ir['textures'][p]['width'],ir['textures'][p]['height']) for p in paths}
        check(len(sizes)==1,'IMAGE_OPTIMIZE_INPUT',key,'dimension mismatch')
        size=next(iter(sizes))
        row=dict(kind='Texture2D',asset=key,output=key,sources=sorted(paths),width=size[0],height=size[1],
                 before=len(data),after=len(data),saved=0,status='skipped')
        rows.append(row)
        if key in protected:
            row['reason']='protected font or shared UI atlas'
            continue
        if len(data)<options.get('min_bytes',65536):
            row['reason']='below texture threshold'
            continue
        try:result,row['reason']=_encode(data,options,key,size)
        except (ValueError,OSError) as error:
            check(False,'IMAGE_OPTIMIZE_INPUT',key,str(error))
        if not result:continue
        blob,suffix,metrics=result
        output='assets/'+sha(blob)+suffix
        outputs[output]=blob
        changes[key]=output
        row.update(output=output,after=len(blob),saved=len(data)-len(blob),status='optimized',**metrics)
    # Two distinct source encodings can intentionally converge on one blob.
    for key in changes:files.pop(key)
    files.update(outputs)
    for entry in ir.get('textures',{}).values():
        entry['asset']=changes.get(entry['asset'],entry['asset'])
    return rows
