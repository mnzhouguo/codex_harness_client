import 'dart:convert';
import 'dart:io';
import 'lib/services/work_node.dart';
import 'lib/services/cloud_knowledge_service.dart';
void check(bool b,String name){if(!b)throw StateError(name);print('PASS $name');}
Future<void> main()async{
 const base='http://127.0.0.1:3781';
 final n=WorkNode(base,1);await n.open();await n.refresh();
 final agent=n.agents.singleWhere((a)=>a['role']=='市场营销')['id'];
 final src=await File('../docs/政策研究/政策证据.json').readAsString();
 const title='全国鸿蒙生态扶持政策研究 · 2026 W51';
 final old=n.projects.where((p)=>p['title']==title).firstOrNull;
 final pid=old?['id']??(await n.request('create',{'title':title,'goal':'识别鸿蒙 PC 渠道、设备与方案的商机，核对申报边界','knowledge':src}))['id'];
 final p={'project':pid};
 Future<WorkData> call(String op,[WorkData input=const {}])=>n.request(op,{...p,...input});
 Future<List> tasks()async{await n.refresh();return n.projects.singleWhere((a)=>a['id']==pid)['tasks'];}
 Future<WorkData> row(int i)async=> (await tasks())[i];
 Future<void> deny(Future<dynamic> action,String name)async{try{await action;}catch(e){if(e is! HttpException)rethrow;print('PASS $name $e');return;}throw StateError(name);}
 final data={'agent':agent,'due':'2026-12-20T15:59:00.000Z','assignee':n.me,'mode':'auto','skill':'harmony-policy','criteria':'核对来源、引文、三条业务线及下一步，禁止将历史指南作为当期资金'};
 if((await tasks()).isEmpty)await call('add',{...data,'title':'政策证据与业务适用性初筛'});
 final a=await row(0);
 if((await tasks()).length==1)await call('add',{...data,'title':'本周商机研判与经营建议','depends':[a['id']],'mode':'manual','criteria':'核对全国覆盖和异常来源、渠道与厂商边界、行动计划，业务负责人确认'});
 final other=WorkNode.randomId();
 final client=CloudKnowledgeService();
 await deny(client.request(base,1,'/api/work',method:'POST',body:{...p,'op':'claim','key':other,'agents':[agent],'device':other}),'non-member');
 final foreign=await client.request(base,7,'/api/work',method:'POST',body:{'op':'list','key':other});check((foreign['projects'] as List).isEmpty,'workspace');
 final b=await row(1);
 if(a['status']=='queued'&&a['versions'].isEmpty){
 await deny(call('submit',{'id':b['id'],'rev':b['rev'],'text':'这是尚未通过前置验收的任务'}),'dependency');
 final jobs=await Future.wait([for(int i=0;i<2;i++)call('claim',{'agents':[agent]})]);
 final job=jobs.singleWhere((j)=>j['task']!=null);check(job['skill']['version']==1,'single lease and published skill v1');
 final bad=jsonDecode(src);bad[0]['quote']='篡改了一段原文引文测试';
 try{WorkNode.execute({...job,'knowledge':jsonEncode(bad)});throw StateError('bad quote');}on FormatException{print('PASS bad quote blocked');}
 final run=job['task'];final ticket={'id':run['id'],'lease':run['lease']};await call('renew',ticket);
 await call('pause',{'id':a['id'],'rev':run['rev']});
 await deny(call('submit',{...ticket,'text':'暂停后不允许写入迟到的结果'}),'late submission');
 }
 Future<void> act(String op,int i,[String? text])async{final t=await row(i);await call(op,{'id':t['id'],'rev':t['rev'],if(text!=null)'text':text});}
 if((await row(0))['status']=='paused')await act('start',0);
 n.grants[pid]=[agent];
 if((await row(0))['status']=='queued')await n.tick();
 final v=await row(0);print('status '+v['status']+' '+(n.error??''));
 if(v['status']=='review'&&v['versions'].length==1){await act('return',0,'补充产品权属、续期核验和验收边界');await n.tick();}
 final t=await row(0);final versions=t['versions'];
 check(versions.length==2&&versions.last['text'].contains('续期核验')&&versions.last['text'].contains('Skill v1')&&versions.last['text'].contains('https://www.nea.gov.cn'),'automatic submission and revision');
 if(t['status']=='review')await act('accept',0);
 check((await row(0))['status']=='done','accepted evidence');
 final report=File('../docs/政策研究/全国鸿蒙生态政策商业机会.md');
 if(await report.exists()&&(await row(1))['status']=='pending')await act('submit',1,await report.readAsString());
 print('FINAL '+(await row(1))['status']);
}
