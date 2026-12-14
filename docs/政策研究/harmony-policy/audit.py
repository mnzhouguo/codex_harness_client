"""从本地清单及归档重建证据索引。用法 python audit.py <data> <output>"""
import csv, hashlib, json, re, sys
from pathlib import Path
from urllib.parse import urlparse

root, out = map(Path, sys.argv[1:])
out.mkdir(exist_ok=True, parents=True)

def read(name):
    with (root/name).open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    result = {int(r['序号']):r for r in rows}
    if len(result) != len(rows): raise ValueError('重复编号')
    return result

def save(name, rows):
    with (out/name).open('w', encoding='utf-8-sig', newline='') as f:
        csv.writer(f).writerows(rows)

catalog = read('鸿蒙政策文件清单.csv')
fetch = read('政策原文抓取结果.csv')
if catalog.keys()!=fetch.keys(): raise ValueError('抓取清单编号不匹配')
regions = '北京 天津 河北 山西 内蒙古 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆'.split()
coverage = {r:[] for r in ['国家']+regions}
index = [['编号','归属','地区','清单标题','原始效力标注（未复核）','来源类型','正文关键词','归档SHA256','相同原件首次编号','原始URL','归档URL','归档文件','复核提示']]
seen, docs = {}, {}
for i,r in sorted(catalog.items()):
    item = fetch[i]
    file = (root/item['保存路径']).resolve()
    url = r['来源URL'].strip()
    if not file.is_relative_to(root.resolve()) or not file.is_file() or (file.stat().st_size != int(item['字节数']) and '正文另存' not in item['抓取状态']) or not file.stat().st_size: raise ValueError(f'归档不一致 {i}')
    digest=hashlib.sha256(file.read_bytes()).hexdigest()
    first=seen.setdefault(digest,i)
    md,=list((root/'markdown').glob(f'*/{i:02d}_*.md'))
    text=re.sub(r'[\s*]+','',md.read_text(encoding='utf-8-sig').partition('\n')[2]);docs[i]=text
    region=next((s for s in coverage if s in md.parent.name),None)
    if region is None and i in (9,10,11,12): region='广东'
    if region is None: raise ValueError(f'归属待补 {i}')
    coverage[region].append(i)
    domain=urlparse(item['来源URL']).hostname or ''
    kind='政府域名' if domain.endswith('.gov.cn') else '其他域名'
    hit='命中' if re.search('鸿蒙|openharmony|harmonyos',text,re.I) else '未命中'
    flag={13:'2025指南，标题非原件名',15:'征求意见稿',19:'场景方向',31:'发布会报道',86:'核对扫描件与属地',87:'媒体转述，正文另存字节差异',97:'媒体转述'}.get(i,'待核发文机关与窗口')
    if i in (25,42,43): flag='三条记录归档完全相同，排除，需重新取证'
    index.append([i,region,r['省市地区'],r['政策文件全称'],r['效力状态'],kind,hit,digest,first,url,item['来源URL'],item['保存路径'],flag])
save('证据台账.csv',index)
save('地区覆盖.csv',[['地区','条目数','对应编号','复核状态']]+[[r,len(ids),' '.join(map(str,ids)),'唯一档案重复，排除待补' if r in ('甘肃','内蒙古') else '有线索，待查当期指南' if ids else '缺少归档，不代表无政策'] for r,ids in coverage.items()])
print('归档',len(catalog),'独立文件',len(seen),'缺口',[k for k,v in coverage.items() if not v], '国家',coverage['国家'],'政府域名',sum(r[5]=='政府域名' for r in index),'关键词',sum(r[6]=='命中' for r in index))
rows=[]
for i,route,quote,condition,action in [
(19,'鸿蒙 PC','分批推动现有存量办公软件、移动应用（App）、终端设备适配开源鸿蒙等操作系统','湖南场景政策没有指定华为 PC 或承诺采购。渠道不能代替研发主体。','找园区国企信息中心，拿应用清单，按机型验证打印、签章和办公兼容性。'),
(13,'设备产品','申报单位生产制造的智能产品','东莞 2025 年指南要求属地法人、制造主体、系统搭载、首次认证和实际应用。历史批次。','向数采设备厂核对证书主体和型号，取得续期指南后再核资格。'),
(98,'设备产品','基于云原生技术和开源鸿蒙等底层核心技术','能源装备研发导向，未明确本企业可获资金。','与能源装备厂验证边缘采集、离线缓存和数据回传，先做非生产环境样机。'),
(82,'解决方案','强化与开源鸿蒙等操作系统的适配','工业互联网平台协作方向，需平台企业及制造客户共同确认接口和预算。','报价拆为终端接入、平台适配和持续运维，以端到端数据完整性验收。')]:
    pos=docs[i].find(quote)
    if pos<0: raise ValueError(f'引文未匹配 {i}')
    rows.append(dict(id=str(i),region=catalog[i]['省市地区'],route=route,quote=quote,condition=condition,action=action,url=fetch[i]['来源URL'],excerpt=docs[i][max(0,pos-60):pos+len(quote)+90]))
(out/'政策证据.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8')



