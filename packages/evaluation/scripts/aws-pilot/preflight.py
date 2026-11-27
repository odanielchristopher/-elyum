import datetime,hashlib,json,subprocess,urllib.request
from pathlib import Path
from aws_trace import AuditedCli
import os
root=Path(__file__).resolve().parents[4]
folder=root/'packages/evaluation/results/aws/preflight'
folder.mkdir(parents=True,exist_ok=True)
profile=os.environ.get('AWS_PROFILE','default')
cli=AuditedCli(folder/'aws-http.jsonl',profile=profile)
def aws(*args):return cli.call(*args,timeout=90)
def price(service,filters):
 result=aws('pricing','get-products','--service-code',service,'--filters',json.dumps([{'Type':'TERM_MATCH','Field':k,'Value':v} for k,v in filters.items()]),'--max-results','100')
 rows=[]
 for string in result['PriceList']:
  p=json.loads(string)
  for term in p['terms'].get('OnDemand',{}).values():
   for rate in term['priceDimensions'].values():
    if rate.get('beginRange')=='0':rows.append({'sku':p['product']['sku'],'publicationDate':p.get('publicationDate'),'attributes':p['product']['attributes'],'rate':rate})
 if not rows:raise RuntimeError('No matching price: '+service+str(filters))
 return rows
identity=aws('sts','get-caller-identity')
ami=aws('ec2','describe-images','--image-ids','ami-0a951420c495183dc')['Images'][0]
prices={
 'ec2':price('AmazonEC2',{'instanceType':'c6i.xlarge','regionCode':'us-east-1','operatingSystem':'Linux','tenancy':'Shared','preInstalledSw':'NA','capacitystatus':'Used'}),
 'gp3':price('AmazonEC2',{'regionCode':'us-east-1','volumeApiName':'gp3','productFamily':'Storage'}),
 's3':price('AmazonS3',{'regionCode':'us-east-1','volumeType':'Standard'}),
 's3put':price('AmazonS3',{'regionCode':'us-east-1','group':'S3-API-Tier1','usagetype':'Requests-Tier1'}),
 's3get':price('AmazonS3',{'regionCode':'us-east-1','group':'S3-API-Tier2','usagetype':'Requests-Tier2'})}
assets={}
for name,url in [('node','https://nodejs.org/dist/v24.15.0/node-v24.15.0-linux-x64.tar.xz'),('oha','https://github.com/hatoo/oha/releases/download/v1.17.0/oha-linux-amd64'),('awscli','https://awscli.amazonaws.com/awscli-exe-linux-x86_64-2.42.4.zip')]:
 file=folder/name
 if not file.exists():urllib.request.urlretrieve(url,file)
 assets[name]={'url':url,'sha256':hashlib.sha256(file.read_bytes()).hexdigest(),'bytes':file.stat().st_size}
shas=urllib.request.urlopen('https://nodejs.org/dist/v24.15.0/SHASUMS256.txt').read().decode()
assert assets['node']['sha256']+'  node-v24.15.0-linux-x64.tar.xz' in shas
result={'checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'identity':identity,'ami':{k:ami[k] for k in ['ImageId','Name','OwnerId','RootDeviceName','Architecture','State']},'prices':prices,'assets':assets,'region':'us-east-1','profile':profile}
(folder/'preflight.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({'identity':identity,'ami':result['ami'],'rates':{k:[x['rate']['pricePerUnit'] for x in v] for k,v in prices.items()},'assets':assets},indent=2))
