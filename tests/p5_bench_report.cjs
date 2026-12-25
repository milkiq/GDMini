'use strict'
const {order}=require('./p5_bench_workload.cjs')
const titles={webgl2:'WebGL2 正式版',noBatch:'每图一次提交',noCull:'跳过屏外剔除',noCache:'逐帧逐出纹理',
              allOff:'三项同时关闭',canvas2d:'Canvas2D 正式版'}
const rounded=n=>n.toFixed(4)
const byteSize=n=>String(n)
const pair=s=>rounded(s.p50)+' / '+rounded(s.p95)
const ratio=s=>s?s.p50.toFixed(2)+'×':'无读数'

function report(summary){
  const {metadata,options,results}=summary
  const docs=[
    '# GDMini 2D 绘制基准',
    '',
    summary.scope==='balanced'?'已完成平衡轮次。数据来自本机浏览器的合成负载。':'这是局部排查记录，未满足正式平衡轮次。',
    '',
    metadata.timestamp+' · Chrome '+metadata.browser+' · '+metadata.platform+' '+metadata.release+' '+metadata.arch,
    '',
    metadata.cpu+' · '+metadata.gpu,
    '',
    '固定 '+summary.dimensions.join('×')+'，每帧 '+summary.commands+' 条图片命令，'+summary.visible+
      ' 个图块可见，'+summary.hidden+' 个在视口外。各组的输入、顺序、事件和目标像素完全相同。',
    options.layout==='grouped'?'本次按纹理分组，相邻图片容易合批。':'本次交错使用四页纹理，像素与分组模式一致，相邻图片均需切换纹理。',
    '',
    '每组两条独立路径，各 '+options.rounds+' 轮。每轮先预热 '+options.warmup+' 次，再记录 '+
      options.samples+' 次。共 '+summary.samples+' 个计时样本，另有 '+summary.pixelChecks+' 个逐字节画面对照、'+
      summary.faultChecks+' 个单列越界负例、'+summary.lastFrameChecks+' 张计时末尾的输出校验。',
    '',
    '## 时间分布',
    '',
    '表中均为 P50 / P95，单位毫秒。倍率按同轮各组的中位数除以正式 WebGL2 中位数，再取各轮比值的中位数。高于 1 表示耗时更长。',
    '',
    '| 组别 | 常规提交 | 提交倍率 | 提交至整屏读回完成 | 读回路径倍率 | RAF 间隔 |',
    '|---|---:|---:|---:|---:|---:|'
  ]
  const csv=['group,metric,unit,n,min,p50,p95,p99,max']
  for(const name of order){
    const {metrics:m,pairedMedianRatios:r}=results[name]
    docs.push('| '+[titles[name],pair(m.submit),ratio(r.submit),pair(m.completed),ratio(r.completed),pair(m.interval)].join(' | ')+' |')
    for(const [key,v] of Object.entries(m))csv.push([name,key,'ms',v.n,v.min,v.p50,v.p95,v.p99,v.max].join(','))
  }
  docs.push('','- 常规提交计时包含 JS 调用和同步驱动等待，逐出组还包含显式释放成本。它不等待 GPU 完成。',
    '- 完成路径单独创建上下文，计时到整屏 RGBA8 读回返回为止。它包含同步、复制与分配开销。对比时不能用两种测试结果相减估算 GPU 时间。',
    '- RAF 间隔包含浏览器调度。浏览器没有提供此处需要的实际显示完成时间。不能据此推算手机帧率、玩家输入延迟或启动耗时。',
    '','## 提交与内存',
    '',
    '以下均为每帧值，除明确注明的首次上传外均取预热后状态。字节数以 B 计。',
    '',
    '| 组别 | GL draw | Canvas drawImage | 首次 / 后续纹理上传 | 后续纹理上传 B | 顶点传输 B | 图片纹理 B | VBO B | 已知分配合计 B |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|')
  for(const name of order){
    const {gpu:g,canvasCalls:c}=results[name]
    const row=g?[titles[name],g.calls,'—',g.firstUploads+' / '+g.steadyUploads,
      ...[g.uploadBytes,g.vertexTransferBytes,g.textureBytes,g.bufferBytes,g.estimatedResidentBytes].map(byteSize)]:
      [titles[name],'—',c.drawImage,'—','—','—','—','—','—']
    docs.push('| '+row.join(' | ')+' |')
  }
  docs.push('',
    '- GL 数据来自独立检查页中真实上下文调用与 renderer.stats 的双向核对。每图一次提交使用较小的顶点缓冲区。批处理会改变缓冲容量和上传次数。',
    '- 合计为图片 RGBA8 纹理、4 字节白色纹理及顶点缓冲的已知申请量。不能代表驱动实际显存。Canvas2D 仅计 API 调用，浏览器内部的 GPU 操作未知。',
    '- 一张同尺寸 RGBA8 画面为 '+summary.oneRGBA8Surface+' B，全部输入图片的未压缩像素为 '+summary.rawDecodedImageBytes+
      ' B。两者均未加入已知分配合计。输入图片预先解码完成，未测网络、资源解码或系统合成。',
    '',
    '## 输出证据','',
    '原始样本在 `raw.json`，各事件分布与逐轮中位数在 `summary.json`。参考 PNG 和压缩的逐组 RGBA 在 `images/`。'+
    '在报告目录运行 `node audit/p5_bench.cjs . --recheck` 复核。该命令仅需 Node.js 22.2 或更新版本。','')
  return {'summary.md':docs.join('\n'),'summary.csv':csv.join('\n')+'\n'}
}
module.exports=report
