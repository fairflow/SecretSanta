<?php
// Stir-up Sunday: the whole server. One POST endpoint; every reply is the state as that person may see it.
// Data: pudding.json and small pictures in one folder outside the web root (STIRUP_DATA, or ~/stirup-data on the host).
//   php api.php create "Christmas 2027" "Robin" robin@example.com    starts a pudding and prints the administrator's password
//   php api.php password "Robin"                                     prints a new password, if the administrator is locked out
declare(strict_types=1);

const VERSION = '1.1';     // the same as in index.html and extension/manifest.json (test/run.mjs checks)
const KINDS = ['unwrap', 'eat', 'do', 'made', 'second', 'cause'];
const CHARMS = ['sixpence', 'thimble', 'ring', 'wishbone', 'anchor', 'horseshoe', 'button'];

class Oops extends Exception {}

function dataDir(): string { return getenv('STIRUP_DATA') ?: dirname(__DIR__, 2) . '/stirup-data'; }
function newId(int $bytes = 4): string { return bin2hex(random_bytes($bytes)); }
function text(array $in, string $k, int $max): string {
    $v = $in[$k] ?? '';
    if (!is_string($v)) throw new Oops("Bad $k");
    return mb_substr(trim(mb_scrub($v)), 0, $max);
}
function webUrl(string $u): string { return preg_match('~^https?://[^\s<>"]+$~i', $u) ? $u : ''; }

/** Runs $f on the data under an exclusive lock, saving whatever it changed. */
function withPudding(callable $f): mixed {
    $path = dataDir() . '/pudding.json';
    if (!is_file($path)) throw new Oops('No pudding has been started here yet.');
    $lock = fopen("$path.lock", 'c');
    flock($lock, LOCK_EX);
    try {
        $before = file_get_contents($path);
        $p = json_decode($before, true, 64, JSON_THROW_ON_ERROR);
        $out = $f($p);
        $after = json_encode($p, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        if ($after !== $before) {
            $daily = "$path." . date('Ymd') . '.bak';       // the file as it was before today's first change
            if (!is_file($daily)) copy($path, $daily);
            save($path, $after);
            $used = array_column($p['items'], 'image');     // pictures no wish uses any more
            foreach (glob(dataDir() . '/*.jpg') as $f) if (!in_array('img:' . basename($f, '.jpg'), $used, true)) unlink($f);
        }
        return $out;
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}
function save(string $path, string $json): void {
    if (file_put_contents("$path.tmp", $json) !== strlen($json)) throw new RuntimeException('disk write failed');
    chmod("$path.tmp", 0600);
    rename("$path.tmp", $path);
}

function person(string $name, string $email, string $password): array {
    return ['name' => $name, 'email' => $email, 'hash' => password_hash($password, PASSWORD_DEFAULT), 'sessions' => [], 'fails' => 0, 'failAt' => 0,
        'seen' => 0, 'stirred' => false, 'surprise' => false];
}
/** A name and address nobody else here has, so there is never a second list to mistake for the first. */
function identity(array $p, array $in, string $but = ''): array {
    $n = text($in, 'name', 40); $e = text($in, 'email', 200);
    if ($n === '') throw new Oops('Who is it?');
    if ($e !== '' && !filter_var($e, FILTER_VALIDATE_EMAIL)) throw new Oops('That email address does not look right.');
    foreach ($p['people'] as $id => $x) if ($id !== $but) {
        if (mb_strtolower($x['name']) === mb_strtolower($n)) throw new Oops("There is already a $n. Two of the same name is how lists get mixed up.");
        if ($e !== '' && strcasecmp($x['email'], $e) === 0) throw new Oops("{$x['name']} already has that email address.");
    }
    return [$n, $e];
}
function goodPassword(array $in, string $k): string {
    $v = $in[$k] ?? '';
    if (!is_string($v) || mb_strlen($v) < 8 || strlen($v) > 72) throw new Oops('A password needs at least 8 characters.');
    return $v;
}
function setPassword(array &$x, string $password): void { $x['hash'] = password_hash($password, PASSWORD_DEFAULT); $x['sessions'] = []; $x['fails'] = 0; }

/** Name or email, and a password. Ten wrong tries rest that name for 15 minutes. Returns the new session, or a complaint. */
function login(array &$p, array $in): array {
    $who = mb_strtolower(text($in, 'who', 200));
    foreach ($p['people'] as &$x) if ($who !== '' && (mb_strtolower($x['name']) === $who || mb_strtolower($x['email']) === $who)) {
        if ($x['fails'] >= 10 && time() - $x['failAt'] < 900) return ['error' => 'Too many wrong tries. Wait 15 minutes, or ask your administrator for a new password.'];
        if (!is_string($in['password'] ?? null) || !password_verify($in['password'], $x['hash'])) { $x['fails'] = $x['fails'] >= 10 ? 1 : $x['fails'] + 1; $x['failAt'] = time(); break; }
        $token = newId(16);
        $x['fails'] = 0;
        $x['sessions'] = array_slice([...$x['sessions'], hash('sha256', $token)], -10);
        return ['token' => $token];
    }
    return ['error' => 'That name and password do not match. Your administrator can give you a new password.'];
}

/** A small JPEG the page has already shrunk. Returns what the wish stores. */
function keepPicture(string $data): string {
    $bin = base64_decode(preg_replace('~^data:image/jpeg;base64,~', '', $data), true);
    $size = $bin ? @getimagesizefromstring($bin) : false;
    if (!$size || $size[2] !== IMAGETYPE_JPEG || max($size[0], $size[1]) > 800) throw new Oops('That picture could not be used.');
    $n = newId(16);
    save(dataDir() . "/$n.jpg", $bin);
    return "img:$n";
}

/** Plain-text mail through the host's own server, as the astro site does it. PHP's built-in server writes mail.log instead of sending. */
function sendMail(array $m): bool {
    $from = getenv('STIRUP_FROM') ?: 'noreply@fairflow.co.uk';
    if (PHP_SAPI === 'cli-server') return file_put_contents(dataDir() . '/mail.log', json_encode($m, JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND) !== false;
    $h = ['From' => mb_encode_mimeheader($m['fromName'], 'UTF-8', 'Q') . " <$from>", 'MIME-Version' => '1.1', 'Content-Type' => 'text/plain; charset=UTF-8', 'Content-Transfer-Encoding' => '8bit'];
    if ($m['reply'] !== '') $h['Reply-To'] = $m['reply'];
    return mail($m['to'], mb_encode_mimeheader($m['subject'], 'UTF-8', 'Q'), $m['body'], $h, "-f$from");
}
/** Queues a letter; it goes once the data is safely saved. */
function letter(array $p, string $id, string $subject, string $body): void {
    global $outbox;
    $x = $p['people'][$id];
    if ($x['email'] === '') throw new Oops("There is no email address for {$x['name']}.");
    $outbox[] = ['name' => $x['name'], 'to' => $x['email'], 'subject' => preg_replace('/\s+/', ' ', $subject), 'body' => $body, 'fromName' => preg_replace('/[\r\n]+/', ' ', $p['title']), 'reply' => $p['people'][$p['organiser']]['email']];
}
function detailsLetter(array $p, string $id, string $password): void {
    $x = $p['people'][$id];
    $site = 'https://' . ($_SERVER['HTTP_HOST'] ?? '') . rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/') . '/';
    letter($p, $id, "{$p['title']}: your wish list", "Hello {$x['name']},\n\nYour list for {$p['title']} is ready. You have just the one.\n\n  $site\n  Name: {$x['name']}\n  Password: $password\n\n"
        . "Put a wish or two on it, then stir the pudding. You can change the password once you are in.\n\n{$p['people'][$p['organiser']]['name']}\n");
}

/**
 * A random draw in which nobody gets themselves or a barred person. Shuffle and retry, which makes every
 * allowed draw equally likely; if the bars are so tight that luck runs out, search exhaustively.
 */
function draw(array $ids, array $bars): ?array {
    $no = [];
    foreach ($ids as $a) $no[$a][$a] = true;
    foreach ($bars as [$a, $b]) { $no[$a][$b] = true; $no[$b][$a] = true; }
    for ($try = 0; $try < 5000; $try++) {
        $to = shuffled($ids);
        foreach ($ids as $i => $a) if (isset($no[$a][$to[$i]])) continue 2;
        return array_combine($ids, $to);
    }
    // augmenting paths: finds a draw if there is one
    $giverOf = [];
    $place = function ($a, array &$seen) use (&$place, &$giverOf, $ids, $no): bool {
        foreach (shuffled($ids) as $b) {
            if (isset($no[$a][$b]) || isset($seen[$b])) continue;
            $seen[$b] = true;
            if (!isset($giverOf[$b]) || $place($giverOf[$b], $seen)) { $giverOf[$b] = $a; return true; }
        }
        return false;
    };
    foreach (shuffled($ids) as $a) { $seen = []; if (!$place($a, $seen)) return null; }
    return array_flip($giverOf);
}
function shuffled(array $a): array {   // Fisher-Yates on the system's secure random source
    for ($i = count($a) - 1; $i > 0; $i--) { $j = random_int(0, $i); [$a[$i], $a[$j]] = [$a[$j], $a[$i]]; }
    return $a;
}

function hasWish(array $p, string $id): bool {
    return $p['people'][$id]['surprise'] || array_filter($p['items'], fn($x) => $x['owner'] === $id && !$x['gone']);
}
/** Emptying your list before the draw takes your stir back, so nobody can be drawn with an empty list. */
function keepStirred(array &$p, string $id): void {
    if ($p['draw'] === null && !hasWish($p, $id)) $p['people'][$id]['stirred'] = false;
}

/** What $me may see. Never says who drew whom, nor that anything on your own list has been taken. */
function view(array $p, string $me): array {
    $boss = $p['organiser'] === $me;
    $people = [];
    foreach ($p['people'] as $id => $x) {
        $row = ['id' => (string)$id, 'name' => $x['name'], 'stirred' => $x['stirred'], 'surprise' => $x['surprise']];
        if ($boss) $row += ['email' => $x['email'], 'seen' => $x['seen']];
        $people[] = $row;
    }
    $items = [];
    foreach ($p['items'] as $id => $x) {
        $own = $x['owner'] === $me;
        if ($own && $x['gone']) continue;
        $row = ['id' => (string)$id] + $x;
        unset($row['by']);
        if ($own) unset($row['gone']);
        else $row['taken'] = $x['by'] === '' ? '' : ($x['by'] === $me ? 'me' : 'someone');
        $items[] = $row;
    }
    $comments = [];
    foreach ($p['comments'] as $id => $x)
        if (!$x['hidden'] || $p['items'][$x['item']]['owner'] !== $me) $comments[] = ['id' => (string)$id] + $x;
    $asks = [];
    foreach ($p['asks'] as $id => $x)
        if ($x['to'] === $me || $x['from'] === $me)
            $asks[] = ['id' => (string)$id, 'q' => $x['q'], 'a' => $x['a'], 'mine' => $x['from'] === $me];
    $out = ['title' => $p['title'], 'date' => $p['date'], 'budget' => $p['budget'], 'me' => $me, 'organiser' => $boss,
        'organiserName' => $p['people'][$p['organiser']]['name'], 'people' => $people, 'items' => $items, 'comments' => $comments, 'asks' => $asks, 'version' => VERSION,
        'drawn' => $p['draw'] !== null, 'drew' => $p['draw'][$me] ?? null, 'charm' => $p['charms'][$me] ?? null];
    if ($boss) $out['bars'] = $p['bars'];
    return $out;
}

function act(array &$p, string $me, string $action, array $in): void {
    $boss = function () use ($p, $me) { if ($p['organiser'] !== $me) throw new Oops('Only the administrator can do that.'); };
    $undrawn = function () use ($p) { if ($p['draw'] !== null) throw new Oops('The names are already drawn. Put them back in the bowl first.'); };
    $item = function (bool $own) use ($p, $me, $in): string {
        $id = $in['id'] ?? '';
        if (!is_string($id) || !isset($p['items'][$id]) || ($p['items'][$id]['owner'] === $me) !== $own) throw new Oops('That wish is no longer there.');
        return $id;
    };
    switch ($action) {
        case 'state': return;

        case 'wish':        // add or edit: always, and only, on your own list
            $new = ['title' => text($in, 'title', 200), 'url' => webUrl(text($in, 'url', 2000)), 'image' => webUrl(text($in, 'image', 2000)),
                'price' => text($in, 'price', 40), 'note' => text($in, 'note', 1000), 'kind' => $in['kind'] ?? '', 'love' => ($in['love'] ?? false) === true];
            if ($new['title'] === '') throw new Oops('Give the wish a name.');
            if (!in_array($new['kind'], KINDS, true)) $new['kind'] = 'unwrap';
            $old = ($in['id'] ?? '') !== '' ? $item(true) : '';
            if ($old !== '' && ($in['image'] ?? '') === $p['items'][$old]['image']) $new['image'] = $in['image'];   // keeps an uploaded picture
            if (is_string($in['photo'] ?? null) && $in['photo'] !== '') $new['image'] = keepPicture($in['photo']);
            if ($old !== '') { $id = $old; $p['items'][$id] = $new + $p['items'][$id]; return; }
            if (count(array_filter($p['items'], fn($x) => $x['owner'] === $me)) >= 200) throw new Oops('That is 200 wishes. Time to let some go.');
            $p['items']['i' . newId()] = $new + ['owner' => $me, 'added' => time(), 'by' => '', 'gone' => false];
            return;

        case 'unwish':      // if someone has already got it, they still see it, marked as removed
            $id = $item(true);
            if ($p['items'][$id]['by'] === '') unset($p['items'][$id]); else $p['items'][$id]['gone'] = true;
            keepStirred($p, $me);
            return;

        case 'surprise': $p['people'][$me]['surprise'] = ($in['on'] ?? false) === true; keepStirred($p, $me); return;

        case 'stir':
            if (!hasWish($p, $me)) throw new Oops('Make a wish first: nobody can stir with an empty list.');
            $p['people'][$me]['stirred'] = true;
            return;

        case 'take':
            $id = $item(false);
            $by = $p['items'][$id]['by'];
            if ($by !== '' && $by !== $me) throw new Oops('Someone else has just taken that one.');
            $p['items'][$id]['by'] = ($in['on'] ?? false) === true ? $me : '';
            if ($p['items'][$id]['by'] === '' && $p['items'][$id]['gone']) unset($p['items'][$id]);
            return;

        case 'comment':     // hidden ones are for everyone but the person whose wish it is
            $id = $in['id'] ?? ''; $t = text($in, 'text', 500);
            if (!is_string($id) || !isset($p['items'][$id])) throw new Oops('That wish is no longer there.');
            if ($t === '') throw new Oops('Write something first.');
            if (count(array_filter($p['comments'], fn($x) => $x['by'] === $me)) >= 200) throw new Oops('That is 200 comments. Have a mince pie.');
            $p['comments']['c' . newId()] = ['item' => $id, 'by' => $me, 'text' => $t, 'at' => time(), 'hidden' => $p['items'][$id]['owner'] !== $me && ($in['hidden'] ?? true) !== false];
            return;

        case 'uncomment':
            $id = $in['id'] ?? '';
            if (!is_string($id) || ($p['comments'][$id]['by'] ?? null) !== $me) throw new Oops('That comment is no longer there.');
            unset($p['comments'][$id]);
            return;

        case 'password':
            if (!is_string($in['old'] ?? null) || !password_verify($in['old'], $p['people'][$me]['hash'])) throw new Oops('Your present password is not right.');
            $keep = hash('sha256', $in['token']);
            setPassword($p['people'][$me], goodPassword($in, 'new'));
            $p['people'][$me]['sessions'] = [$keep];        // signs out everywhere else
            return;

        case 'ask':
            if ($p['draw'] === null) throw new Oops('You can ask once the names are drawn.');
            $q = text($in, 'q', 500);
            if ($q === '') throw new Oops('Write a question first.');
            if (count(array_filter($p['asks'], fn($x) => $x['from'] === $me)) >= 30) throw new Oops('That is 30 questions. Time to decide!');
            $p['asks']['q' . newId()] = ['to' => $p['draw'][$me], 'from' => $me, 'q' => $q, 'a' => ''];
            return;

        case 'answer':
            $id = $in['id'] ?? '';
            if (!is_string($id) || ($p['asks'][$id]['to'] ?? null) !== $me) throw new Oops('That question is no longer there.');
            $p['asks'][$id]['a'] = text($in, 'a', 1000);
            return;

        case 'settings':
            $boss();
            $t = text($in, 'title', 80);
            if ($t !== '') $p['title'] = $t;
            $d = text($in, 'date', 10);
            if (preg_match('/^\d{4}-\d\d-\d\d$/', $d)) $p['date'] = $d;
            $p['budget'] = text($in, 'budget', 40);
            return;

        case 'person':
            $boss(); $undrawn();
            [$n, $e] = identity($p, $in);
            if (count($p['people']) >= 60) throw new Oops('60 people is the most one pudding will feed.');
            $pw = goodPassword($in, 'password');
            $id = 'p' . newId();
            $p['people'][$id] = person($n, $e, $pw);
            if (($in['mail'] ?? false) === true) detailsLetter($p, $id, $pw);
            return;

        case 'edit':        // the administrator's changes to a person: name, email and, if given, a new password
            $boss();
            $id = $in['id'] ?? '';
            if (!is_string($id) || !isset($p['people'][$id])) throw new Oops('That person is no longer here.');
            [$n, $e] = identity($p, $in, $id);
            $p['people'][$id]['name'] = $n; $p['people'][$id]['email'] = $e;
            if (($in['password'] ?? '') !== '') {
                if ($id === $me) throw new Oops('Change your own password under Your password.');
                $pw = goodPassword($in, 'password');
                setPassword($p['people'][$id], $pw);
                if (($in['mail'] ?? false) === true) detailsLetter($p, $id, $pw);
            }
            return;

        case 'mail':
            $boss();
            $ids = $in['to'] ?? null; $sub = text($in, 'subject', 150); $body = text($in, 'body', 5000);
            if (!is_array($ids) || !$ids || $sub === '' || $body === '') throw new Oops('Choose who it is for, and write a subject and a message.');
            foreach (array_unique(array_filter($ids, 'is_string')) as $id) if (isset($p['people'][$id])) letter($p, $id, $sub, $body);
            return;

        case 'unperson':
            $boss(); $undrawn();
            $id = $in['id'] ?? '';
            if (!is_string($id) || !isset($p['people'][$id]) || $id === $me) throw new Oops('That person cannot be removed.');
            unset($p['people'][$id]);
            $p['items'] = array_filter($p['items'], fn($x) => $x['owner'] !== $id);
            foreach ($p['items'] as &$x) if ($x['by'] === $id) $x['by'] = '';
            unset($x);
            $p['items'] = array_filter($p['items'], fn($x) => !($x['gone'] && $x['by'] === ''));
            $p['bars'] = array_values(array_filter($p['bars'], fn($b) => !in_array($id, $b, true)));
            return;

        case 'bar':         // two people who should not draw each other; the same pair again lifts it
            $boss(); $undrawn();
            $pair = [$in['a'] ?? '', $in['b'] ?? ''];
            if (!is_string($pair[0]) || !is_string($pair[1]) || !isset($p['people'][$pair[0]], $p['people'][$pair[1]]) || $pair[0] === $pair[1]) throw new Oops('Choose two different people.');
            sort($pair);
            $rest = array_values(array_filter($p['bars'], fn($b) => $b !== $pair));
            $p['bars'] = count($rest) < count($p['bars']) ? $rest : [...$rest, $pair];
            return;

        case 'draw':
            $boss(); $undrawn();
            $ids = array_map('strval', array_keys($p['people']));
            if (count($ids) < 3) throw new Oops('You need at least three people for a secret.');
            $late = array_filter($p['people'], fn($x) => !$x['stirred']);
            if ($late && ($in['anyway'] ?? false) !== true) throw new Oops('Not everyone has stirred yet.');
            $d = draw($ids, $p['bars']);
            if (!$d) throw new Oops('No draw is possible with those pairs kept apart. Lift one and try again.');
            $p['draw'] = $d;
            $c = [];
            while (count($c) < count($ids)) $c = [...$c, ...shuffled(CHARMS)];
            $p['charms'] = array_combine($ids, array_slice($c, 0, count($ids)));
            return;

        case 'undraw': $boss(); $p['draw'] = null; $p['charms'] = []; $p['asks'] = []; return;
    }
    throw new Oops('Unknown action.');
}

function stirUpSunday(int $year): string {   // the last Sunday before Advent: always 20 to 26 November
    $d = new DateTimeImmutable("$year-11-20");
    return $d->modify('+' . (7 - (int)$d->format('w')) % 7 . ' days')->format('Y-m-d');
}

if (PHP_SAPI === 'cli') {
    [$cmd, $a1, $a2, $a3] = array_map('trim', array_slice($argv, 1)) + ['', '', '', ''];
    $file = dataDir() . '/pudding.json';
    $pw = newId(5);
    if ($cmd === 'create' && $a1 !== '' && $a2 !== '' && ($a3 === '' || filter_var($a3, FILTER_VALIDATE_EMAIL))) {
        if (is_file($file)) { fwrite(STDERR, "There is already a pudding in " . dataDir() . "\n"); exit(1); }
        if (!is_dir(dataDir())) mkdir(dataDir(), 0700, true);
        $year = (int)($argv[5] ?? 0) ?: (int)date('Y') + (date('m-d') > '11-20' ? 1 : 0);
        save($file, json_encode(['title' => $a1, 'date' => stirUpSunday($year), 'budget' => '', 'organiser' => 'p1', 'people' => ['p1' => person($a2, $a3, $pw)],
            'items' => [], 'comments' => [], 'asks' => [], 'bars' => [], 'draw' => null, 'charms' => []], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
        echo "$pw\n";
    } elseif ($cmd === 'password' && $a1 !== '') {
        $found = withPudding(function (array &$p) use ($a1, $pw) {
            foreach ($p['people'] as &$x) if (mb_strtolower($x['name']) === mb_strtolower($a1)) { setPassword($x, $pw); return true; }
            return false;
        });
        if (!$found) { fwrite(STDERR, "Nobody here is called $a1\n"); exit(1); }
        echo "$pw\n";
    } else { fwrite(STDERR, "usage: php api.php create TITLE NAME [EMAIL] [YEAR] | password NAME\n"); exit(2); }
    exit;
}

if (is_string($_GET['img'] ?? null) && preg_match('/^[0-9a-f]{32}$/', $_GET['img'])) {     // names are unguessable
    $f = dataDir() . "/{$_GET['img']}.jpg";
    if (!is_file($f)) { http_response_code(404); exit; }
    header('Content-Type: image/jpeg'); header('X-Content-Type-Options: nosniff'); header('Cache-Control: private, max-age=31536000, immutable');
    readfile($f);
    exit;
}

// Identity is the token in the body, never a cookie, so any origin may call: that is what lets the browser extension work.
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
header('Content-Type: application/json; charset=utf-8');
try {
    $raw = file_get_contents('php://input', false, null, 0, 400001);
    $in = strlen($raw) <= 400000 ? json_decode($raw, true, 8) : null;
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !is_array($in)) throw new Oops('Bad request.');
    $outbox = [];
    $out = withPudding(function (array &$p) use ($in) {
        if (($in['action'] ?? '') === 'login') return login($p, $in);
        $key = is_string($in['token'] ?? null) ? hash('sha256', $in['token']) : '';
        foreach ($p['people'] as $id => $x) if (in_array($key, $x['sessions'], true)) {
            $me = (string)$id;
            if (time() - $x['seen'] > 3600) $p['people'][$me]['seen'] = time();
            act($p, $me, is_string($in['action'] ?? null) ? $in['action'] : '', $in);
            $p['comments'] = array_filter($p['comments'], fn($c) => isset($p['items'][$c['item']], $p['people'][$c['by']]));
            return view($p, $me);
        }
        return ['error' => 'Please log in.', 'login' => true];
    });
    if (isset($out['error'])) http_response_code(isset($out['login']) ? 401 : 400);
    foreach ($outbox as $m) $out['mailed'][sendMail($m) ? 'ok' : 'failed'][] = $m['name'];
    echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (Oops $e) {
    http_response_code(400);
    echo json_encode(['error' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    error_log('stirup: ' . $e);
    http_response_code(500);
    echo json_encode(['error' => 'Something went wrong on the server. Nothing was changed.']);
}
