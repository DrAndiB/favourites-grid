import http.server,threading,base64,io
from PIL import Image,ImageDraw
def png(c,n=180,round_=False):
    im=Image.new('RGBA',(n,n),(0,0,0,0) if round_ else c);d=ImageDraw.Draw(im)
    if round_: d.ellipse((4,4,n-4,n-4),fill=c)
    else: d.rectangle((n*.3,n*.3,n*.7,n*.7),fill='white')
    b=io.BytesIO();im.save(b,'PNG');return b.getvalue()
class H(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a):pass
    def do_GET(s):
        host=s.headers['Host'].split(':')[0];p=s.path.split('?')[0]
        ct='text/html; charset=utf-8';code=200;h={}
        cols={'alpha':'#c23b22','beta':'#1f6f8b','gamma':'#3d7a3d'}
        k=host.split('.')[0]
        if p=='/icon.png': ct='image/png';b=png(cols.get(k,'#555'),180,k=='beta')
        elif p=='/favicon.ico' or p=='/apple-touch-icon.png': code=404;b=b''
        else:
            link='' if k=='delta' else '<link rel="apple-touch-icon" sizes="180x180" href="/icon.png">'
            vp='' if p=='/wide' else '<meta name="viewport" content="width=device-width">'
            w='width:1200px' if p=='/wide' else ''
            b=f'<!doctype html><html><head>{vp}<title>{k.title()} News | All the day</title>{link}</head><body style="font:18px serif;{w}"><h1>{k}</h1><input id=i placeholder=type>{"<p>Lorem ipsum dolor sit amet. "*200}</body></html>'.encode()
            if p=='/strict': h={'Content-Security-Policy':"default-src 'none'; img-src 'none'; style-src 'none'; frame-src 'none'",'Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Opener-Policy':'same-origin','X-Frame-Options':'DENY'}
        s.send_response(code);s.send_header('Content-Type',ct);s.send_header('Content-Length',str(len(b)))
        for a,c in h.items(): s.send_header(a,c)
        s.end_headers();s.wfile.write(b)
def start(port=8099):
    srv=http.server.ThreadingHTTPServer(('0.0.0.0',port),H);threading.Thread(target=srv.serve_forever,daemon=True).start()
if __name__=='__main__': start();threading.Event().wait()
