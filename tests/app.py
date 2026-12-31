# Parcours complet avec un faux Supabase et des données inventées.
import json, re, threading, functools, http.server, os, sys, base64, time
from playwright.sync_api import sync_playwright
SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site')
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('localhost', 8123), functools.partial(H, directory=SITE)); threading.Thread(target=srv.serve_forever, daemon=True).start()
j = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
TOK = j({'alg': 'HS256', 'typ': 'JWT'}) + '.' + j({'sub': 'u1', 'exp': int(time.time()) + 3600, 'role': 'authenticated'}) + '.x'
tr = [x for i in range(90) for x in ((7.2, 150) if i // 12 % 2 else (5, 112))]
DB = {'abonnements': [], 'seances': [{'id': 2, 'type': 'running', 'data': {'d': '2027-01-05-1830', 't': 'Course test', 'km': 1.6, 'sec': 900, 'fc': 131, 'fmax': 165, 'cad': 140, 'tr': tr, 'chg': 44, 'te': 2.5, 'tel': 'TEMPO', 'rct': 286, 'rca': 160, 'cal': 150, 'vmax': 9.6}}, {'id': 1, 'type': 'walking', 'data': {'d': '2027-01-04-1800', 't': 'Marche', 'km': 2, 'sec': 1500, 'fc': 100, 'chg': 20}}, {'id': 3, 'type': 'cycling', 'data': {'d': '2027-01-05-1000', 't': 'Velo', 'km': 12, 'sec': 3000, 'fc': 150, 'fmax': 178, 'chg': 170, 'te': 4.8, 'hz': [0, 90, 700, 2000, 210]}}],
      'mesures': [{'cle': 'vo2', 'jour': '2027-01-04', 'data': {'v': 35.2}}, {'cle': 'poids', 'jour': '2027-01-04', 'data': {'kg': 80}}, {'cle': 'age', 'jour': '2027-01-06', 'data': {'age': 40, 'reel': 38}}, {'cle': 'zones', 'jour': '2027-01-06', 'data': {'max': 190, 'z': [95, 114, 133, 152, 171]}}],
      'jours': [{'jour': '2027-01-06', 'data': {'s': 7.4, 'v': 45, 'b': 80, 'fr': 60, 'pas': 5000, 'sp': 1.2, 'sl': 4.1, 'sx': 1.9, 'sa': .2, 'sn': 8.3, 'sd': 23.6, 'sf': 7.1, 'ss': 76, 'st': 30, 'im': 20, 'iv': 10}}], 'saisies': [{'col': 'cfg', 'id': 'reglages', 'data': {'days': [2, 5], 'plan': 'basecamp'}}, {'col': 'runs', 'id': '2027-01-05-1830', 'data': {'t': 'Mon titre', 'eff': 4}}],
      'synchros': [{'quand': '2027-01-06T06:17:00Z', 'ok': True, 'detail': {}}]}
posts = []
def api(r):
    q, u = r.request, r.request.url; cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
    out = lambda o, s=200: r.fulfill(status=s, headers=cors, content_type='application/json', body=json.dumps(o))
    if q.method == 'OPTIONS': return out({})
    if '/auth/v1/token' in u:
        return out({'access_token': TOK, 'refresh_token': 'r', 'token_type': 'bearer', 'expires_in': 3600, 'user': {'id': 'u1', 'email': 'a@b.c'}}) if q.post_data_json.get('password') == 'bon' else out({'code': 400, 'error_code': 'invalid_credentials', 'msg': 'x'}, 400)
    if '/auth/' in u: return out({})
    if '/rpc/cle_notifs' in u: return out('BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U')
    if '/rpc/essai' in u: return out(True)
    if '/rpc/' in u: DB['synchros'][0] = {'quand': '2027-01-06T08:00:00Z', 'ok': True, 'detail': {}}; return out(True)
    t = re.search(r'/rest/v1/(\w+)', u)[1]
    if q.method == 'GET': return out(DB[t])
    posts.append((q.method, q.post_data_json if q.post_data else u)); return out([], 201)
with sync_playwright() as p:
    b = p.chromium.launch(); err = []
    for W, HT, c in ((1200, 900, 'light'), (390, 844, 'dark')):
        x = b.new_context(viewport={'width': W, 'height': HT}, color_scheme=c); x.route('https://*.supabase.co/**', api); x.grant_permissions(['notifications']); x.add_init_script("window.__p=0;const f={endpoint:'https://push.test/1',toJSON:()=>({endpoint:'https://push.test/1',keys:{p256dh:'a',auth:'b'}}),unsubscribe:async()=>true};PushManager.prototype.getSubscription=async()=>null;PushManager.prototype.subscribe=async()=>f;Object.defineProperty(Notification,'permission',{get:()=>window.__p?'granted':'default'});Notification.requestPermission=async()=>{window.__p=1;return'granted'}"); g = x.new_page(); g.clock.install(time='2027-01-06T09:00:00'); g.clock.resume()
        g.on('pageerror', lambda e: (err.append(str(e)), print('ERREUR', str(e)[:300]))); g.on('console', lambda m: err.append(m.text) if m.type == 'error' and '400' not in m.text else None)
        g.goto('http://localhost:8123/'); g.wait_for_selector('#login:not([hidden])'); g.wait_for_timeout(300); g.screenshot(path=f'/tmp/p/login{W}.png')
        g.fill('#lMail', 'a@b.c'); g.fill('#lPass', 'faux'); g.click('#lGo'); g.wait_for_selector('#lMsg:has-text("incorrect")')
        g.fill('#lPass', 'bon'); g.click('#lGo'); g.wait_for_selector('#login', state='hidden'); g.wait_for_timeout(1200)
        g.screenshot(path=f'/tmp/p/home{W}.png', full_page=True); assert '7' in g.inner_text('#etat'), g.inner_text('#etat')
        d = g.inner_text('#dec'); assert 'Décale la course' in d and 'jeudi' in d and 'Ta course de mardi' in d, d
        cfg = lambda: [q for q in posts if isinstance(q[1], (dict, list)) and 'reglages' in json.dumps(q[1])][-1][1]
        g.click('#dec [data-ok]'); g.wait_for_timeout(500); c1 = cfg(); c1 = c1[0] if isinstance(c1, list) else c1; assert c1['data']['wd'] == {'0': [3, 5]}, c1; assert 'Décale' not in g.inner_text('#dec')
        g.click('#toast [data-un]'); g.wait_for_timeout(500); c1 = cfg(); c1 = c1[0] if isinstance(c1, list) else c1; assert 'wd' not in c1['data'], c1; assert 'Décale' in g.inner_text('#dec')
        g.click('#dec [data-no]'); g.wait_for_timeout(300); assert 'Décale' not in g.inner_text('#dec'); g.click('#dec [data-vu]'); g.wait_for_timeout(300); assert g.is_hidden('#dec')
        g.evaluate("location.hash='seances'"); g.wait_for_timeout(700); t = g.inner_text('#v-seances'); assert 'Mon titre' in t and 'Marches' in t and 'Vélo' in t, t; g.screenshot(path=f'/tmp/p/se{W}.png', full_page=True)
        g.evaluate("document.querySelectorAll('#det details').forEach(d=>d.open=true)"); n0 = len(posts); g.fill('#nE', '7'); g.dispatch_event('#nE', 'change'); g.wait_for_timeout(600); assert len(posts) > n0; s = posts[-1][1]; s = s[0] if isinstance(s, list) else s
        assert s['data'] == {'t': 'Mon titre', 'eff': 7}, s
        g.evaluate("location.hash='recup'"); g.wait_for_timeout(900); t = g.inner_text('#sante'); assert all(k in t for k in ('Dernière nuit', 'Charge sur 7 jours', 'Ta capacité', '133')), t; assert g.evaluate('document.documentElement.scrollWidth') <= W; g.screenshot(path=f'/tmp/p/pr{W}.png', full_page=True)
        g.evaluate("location.hash='plan'"); g.wait_for_timeout(700); g.screenshot(path=f'/tmp/p/pl{W}.png')
        g.evaluate("location.hash='donnees'"); g.wait_for_timeout(500); assert g.input_value('#iM') == '190'; g.click('#bPush'); g.wait_for_selector('#nMsg:has-text("Activées")'); g.click('#bEss'); g.wait_for_selector('#nMsg:has-text("Essai envoyé")'); g.screenshot(path=f'/tmp/p/do{W}.png', full_page=True); a = g.inner_text('#gSync'); g.click('#bSync'); g.wait_for_timeout(5000); assert g.inner_text('#gSync') != a, a; print(W, a, '->', g.inner_text('#gSync'), '|', g.inner_text('#saveMsg'))
        assert g.evaluate('document.documentElement.scrollWidth') <= W
        g.reload(); g.wait_for_timeout(1000); assert g.is_hidden('#login'); g.evaluate('navigator.serviceWorker.ready.then(()=>1)')
        x.set_offline(True); g.reload(); g.wait_for_timeout(1000); assert g.is_hidden('#login') and "Mon titre" in g.evaluate("localStorage.getItem('bc')"), 'hors ligne'; x.set_offline(False)
        g.evaluate("location.hash='donnees'"); g.wait_for_timeout(400); g.click('#bOut'); g.wait_for_timeout(1500); g.wait_for_selector('#login:not([hidden])'); assert g.evaluate("localStorage.getItem('bc')") is None or 'Mon titre' not in g.evaluate("localStorage.getItem('bc')")
    b.close(); print('erreurs :', [e for e in err if 'ERR_INTERNET' not in e and 'ERR_FAILED' not in e] or 'aucune')
