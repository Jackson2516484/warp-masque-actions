// 配置结构测试。跑: node test/config.test.mjs
import { buildConfig, CC_PRESETS, DEFAULT_CC } from "../src/config.js";

const warp = {
  privateKey: "MGsCAQEEIFAKE", peerPublicKey: "MFkwEwFAKE",
  ipv4: "172.16.0.2", ipv6: "2606:4700:110::1",
  deviceId: "x", registeredAt: new Date().toISOString(),
};
const opera = {
  username: "USER", password: "PASS",
  landings: [
    { tag: "亚洲1", loc: "亚洲", ip: "77.111.245.1", port: 443, host: "as0.sec-tunnel.com" },
    { tag: "欧洲1", loc: "欧洲", ip: "77.111.247.1", port: 443, host: "eu0.sec-tunnel.com" },
  ],
};

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log("  ✓", n)) : (fail++, console.log("  ✗", n)); };

const { yaml, entries, combos } = buildConfig(warp, opera);
const groups = [...yaml.matchAll(/^  - name: (.+)$/gm)].map((m) => m[1]);
const proxyNames = [...yaml.matchAll(/^  - \{name: "([^"]+)"/gm)].map((m) => m[1]);
const entryNames = [...yaml.matchAll(/^  - name: (\S+)\n    type: masque$/gm)].map((m) => m[1]);

t(`接入点 ${entries} 个`, entries === 57);
t(`组合 ${combos} 个 (2 落地 x 10 精选首跳，瘦身版)`, combos === 20);
t("有 WARP直连 组", groups.includes("WARP直连"));
t("有三个地区组",
  ["亚洲线路", "欧洲线路"].every((g) => groups.includes(g)));

// WARP直连 组的成员必须都是接入点，不能混进组合节点
const warpGroup = yaml.split("  - name: WARP直连")[1].split("\n  - name:")[0];
const members = [...warpGroup.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
t(`WARP直连 有 ${members.length} 个成员`, members.length === 57);
t("成员都是接入点(不含 @)", members.every((m) => !m.includes("@")));
t("成员都在 proxies 里定义", members.every((m) => entryNames.includes(m)));

// 节点选择里要同时有地区组和直连
const sel = yaml.split("  - name: 🚀 节点选择")[1].split("\n  - name:")[0];
t("节点选择含 WARP直连", sel.includes("WARP直连"));
t("节点选择含地区线路", sel.includes("亚洲线路"));

// 组合节点必须带 dialer-proxy，直连节点必须不带
t("组合节点都带 dialer-proxy",
  (yaml.match(/dialer-proxy:/g) || []).length === combos);
t("组合节点名格式正确", proxyNames.every((n) => /^[\u4e00-\u9fa5]+\d+@/.test(n)));

// 不能有悬空引用
const groupSection = yaml.slice(yaml.indexOf("proxy-groups:"), yaml.indexOf("rule-providers:"));
const allRefs = [...groupSection.matchAll(/^      - "?([^"\n]+)"?$/gm)].map((m) => m[1].trim());
const defined = new Set([...groups, ...proxyNames, ...entryNames, "DIRECT", "REJECT"]);
const dangling = [...new Set(allRefs.filter((r) => !defined.has(r)))];
t(`无悬空引用${dangling.length ? " (" + dangling.slice(0, 3) + ")" : ""}`, dangling.length === 0);

// Proton 相关（回归用，这两条都是线上实测踩出来的）
{
  const proton = {
    privateKey: "PK", expiresAt: Math.floor(Date.now()/1000)+604800,
    servers: [
      { name: "日本1", cc: "JP", ip: "1.1.1.1", port: 51820, pub: "A" },
      { name: "日本2", cc: "JP", ip: "1.1.1.2", port: 51820, pub: "B" },
      { name: "美国1", cc: "US", ip: "2.2.2.1", port: 51820, pub: "C" },
    ],
  };
  const r2 = buildConfig(warp, opera, proton);
  const y = r2.yaml;

  // WireGuard 的 UDP 从接入点发出，分到 IPv6 接入点的话
  // 纯 IPv4 机器上会全部 network is unreachable
  const dps = [...y.matchAll(/type: wireguard[\s\S]*?dialer-proxy: (\S+)/g)].map(m => m[1]);
  t(`Proton 接入点全是 IPv4 (${dps.length} 个)`,
    dps.length === 3 && dps.every(d => !d.startsWith("v6-")));

  // 10.2.0.1 是隧道内网 DNS，配上会让解析请求自己路由回 Proton 节点，死循环
  t("Proton 节点不带隧道内 DNS", !/10\.2\.0\.1/.test(y));

  const gs2 = [...y.matchAll(/^  - name: (.+)$/gm)].map(m => m[1]);
  t("Proton线路 是 select 组", /- name: Proton线路\n    type: select/.test(y));
  t("按国家分组", gs2.includes("Proton-日本") && gs2.includes("Proton-美国"));
  t("有自动选择组", gs2.includes("Proton-自动"));

  const jp = y.split("  - name: Proton-日本")[1].split("\n  - name:")[0];
  t("国家组只含该国节点",
    jp.includes("日本1") && jp.includes("日本2") && !jp.includes("美国1"));
}

// Windscribe（和 Opera 同构，但只轮接入点不做笛卡尔积）
{
  const wind = {
    username: "WU", password: "WP",
    servers: [
      { tag: "香港1", loc: "香港", host: "hk-016.totallyacdn.com", port: 443 },
      { tag: "香港2", loc: "香港", host: "hk-014.totallyacdn.com", port: 443 },
      { tag: "英国1", loc: "英国", host: "uk-048.totallyacdn.com", port: 443 },
    ],
  };
  const r3 = buildConfig(warp, opera, null, wind);
  const y = r3.yaml;
  const gs3 = [...y.matchAll(/^  - name: (.+)$/gm)].map((m) => m[1]);

  t(`Windscribe 节点 ${r3.wind} 个`, r3.wind === 3);
  t("Windscribe线路 是 select 组", /- name: Windscribe线路\n    type: select/.test(y));
  t("按地区分组", gs3.includes("WS-香港") && gs3.includes("WS-英国"));
  t("有自动选择组", gs3.includes("WS-自动"));

  const hk = y.split("  - name: WS-香港")[1].split("\n  - name:")[0];
  t("地区组只含该地区节点",
    hk.includes("WS-香港1") && hk.includes("WS-香港2") && !hk.includes("WS-英国1"));

  // 同 Proton：dialer-proxy 只能是 IPv4 接入点
  const wdp = [...y.matchAll(/name: "WS-[^"]+"[^\n]*dialer-proxy: (\S+)\}/g)].map((m) => m[1]);
  t(`Windscribe 接入点全是 IPv4 (${wdp.length} 个)`,
    wdp.length === 3 && wdp.every((d) => !d.startsWith("v6-")));

  const sel3 = y.split("  - name: 🚀 节点选择")[1].split("\n  - name:")[0];
  t("节点选择含 Windscribe线路", sel3.includes("Windscribe线路"));

  // 没传 wind 时不该冒出任何 WS 相关的东西
  t("不传 wind 就没有 WS 分组", !buildConfig(warp, opera).yaml.includes("Windscribe线路"));

  // 悬空引用（含 Windscribe 分组）
  const gsec = y.slice(y.indexOf("proxy-groups:"), y.indexOf("rule-providers:"));
  const refs3 = [...gsec.matchAll(/^      - "?([^"\n]+)"?$/gm)].map((m) => m[1].trim());
  const names3 = [...y.matchAll(/^  - \{name: "([^"]+)"/gm)].map((m) => m[1]);
  const ents3 = [...y.matchAll(/^  - name: (\S+)\n    type: masque$/gm)].map((m) => m[1]);
  const def3 = new Set([...gs3, ...names3, ...ents3, "DIRECT", "REJECT"]);
  const dang3 = [...new Set(refs3.filter((r) => !def3.has(r)))];
  t(`无悬空引用${dang3.length ? " (" + dang3.slice(0, 3) + ")" : ""}`, dang3.length === 0);
}

// AI 分组
{
  const y = buildConfig(warp, opera).yaml;
  const gs = [...y.matchAll(/^  - name: (.+)$/gm)].map((m) => m[1]);

  t("有 AI服务 分组", gs.includes("🤖 AI服务"));
  t("旧的 OpenAi 分组已改名", !gs.includes("🤖 OpenAi"));
  t("没有指向 OpenAi 的残留规则", !y.includes(",🤖 OpenAi"));

  // 各家都要能命中
  const must = [
    "anthropic.com", "grok.com", "perplexity.ai", "chatgpt.com",
    "gemini.google.com", "notebooklm.google.com",
    "midjourney.com", "huggingface.co", "cursor.com", "elevenlabs.io",
    "mistral.ai", "meta.ai", "openrouter.ai",
  ];
  const miss = must.filter((d) => !y.includes(`DOMAIN-SUFFIX,${d},🤖 AI服务`));
  t(`覆盖各家 AI${miss.length ? " 缺:" + miss.slice(0, 3) : ""}`, miss.length === 0);

  // 共用域名不能进来，否则会把无关流量拽进 AI 分组
  const tooWide = ["googleapis.com", "cloudflare.com", "stripe.com", "sentry.io", "bing.com"];
  const bad = tooWide.filter((d) => y.includes(`DOMAIN-SUFFIX,${d},🤖 AI服务`));
  t(`没有过宽的共用域名${bad.length ? " (" + bad + ")" : ""}`, bad.length === 0);

  // 内联规则必须排在 RULE-SET 之前，否则会被上游更宽的条目抢先命中
  const rs = y.indexOf("  - RULE-SET,");
  const inl = y.indexOf("  - DOMAIN-SUFFIX,");
  t("内联 AI 规则排在 RULE-SET 前", inl > 0 && inl < rs);

  // 域名不能重复
  const ds = [...y.matchAll(/^  - DOMAIN-SUFFIX,([^,]+),🤖 AI服务$/gm)].map((m) => m[1]);
  t(`AI 域名 ${ds.length} 条无重复`, new Set(ds).size === ds.length);

  // 国产 AI 不绕美国，走快速的节点选择
  t("国产 AI 走节点选择不绕美国",
    y.includes("DOMAIN-SUFFIX,deepseek.com,🚀 节点选择") &&
    y.includes("DOMAIN-SUFFIX,kimi.com,🚀 节点选择"));
  // AI 分组要能选到所有落地，且默认就是美国落地
  const ai = y.split("  - name: 🤖 AI服务")[1].split("\n  - name:")[0];
  t("AI服务 默认成员是美国落地",
    /^    proxies:\n      - 🇺🇸 美国落地$/m.test(ai));
  t("AI服务 能选地区线路", ai.includes("亚洲线路"));
  t("AI服务 能选 WARP直连", ai.includes("WARP直连"));
}

// Zero Trust 与 consumer WARP 并存：三族节点（免费边缘 / 团队边缘 / 落地）
// 都要在同一份订阅里活着。
//
// 这一块是回归重点。以前的 bug 是 rebuild 里写了
// `const warp = zt || await getWarp()` —— ZT 设备一上位就把 consumer 那份
// 整个丢掉，而 config.js 又拿 ZT 的密钥去生成 198/199 那 57 个免费边缘
// 节点，那些节点在 CF 那边认证不过，客户端里表现就是「只能用 ZT 的」。
{
  // 故意用和 consumer 不同的密钥，才能验出「密钥有没有串族」
  const ztDev = {
    privateKey: "MGsCAQEEIZTKEY", peerPublicKey: "MFkwEwDZTPUB",
    ipv4: "172.16.0.9", ipv6: "2606:4700:110::9",
    deviceId: "z", registeredAt: new Date().toISOString(),
    zeroTrust: true, accountType: "team",
  };

  // ---- 只有 ZT（consumer 注册失败时的降级形态）----
  const solo = buildConfig(null, opera, null, null, ztDev);
  const gsSolo = [...solo.yaml.matchAll(/^  - name: (.+)$/gm)].map((m) => m[1]);
  t("ZT 标记为启用", solo.zeroTrust === true);
  t(`团队边缘 ${solo.teamEdges} 个 (2 IP x 7 端口)`, solo.teamEdges === 14);
  t("有 ZT团队边缘 组", gsSolo.includes("ZT团队边缘"));
  t("只有 ZT 时不出 WARP直连 组", !gsSolo.includes("WARP直连"));
  t("只有 ZT 时不出 ⚡ 聚合WARP 组", !gsSolo.includes("⚡ 聚合WARP"));
  t(`只有 ZT 时接入点就 ${solo.entries} 个`, solo.entries === 14);
  // 关键：ZT 密钥绝不能拿去生成免费边缘节点，那 57 个全是死节点
  t("只有 ZT 时不生成 198/199 节点", !/server: 162\.159\.19[89]/.test(solo.yaml));
  const selSolo = solo.yaml.split("  - name: 🚀 节点选择")[1].split("\n  - name:")[0];
  t("只有 ZT 时节点选择不引用 WARP直连", !selSolo.includes("WARP直连"));

  // ---- 兼容老调用：把 ZT 设备当 warp 传 ----
  const legacy = buildConfig(ztDev, opera);
  t("ZT 设备当 warp 传也能识别",
    legacy.zeroTrust === true && legacy.teamEdges === 14 && legacy.entries === 14);

  // ---- 两份并存 ----
  const proton = {
    privateKey: "PK", expiresAt: Math.floor(Date.now() / 1000) + 604800,
    servers: [
      { name: "日本1", cc: "JP", ip: "1.1.1.1", port: 51820, pub: "A" },
      { name: "日本2", cc: "JP", ip: "1.1.1.2", port: 51820, pub: "B" },
      { name: "美国1", cc: "US", ip: "2.2.2.1", port: 51820, pub: "C" },
    ],
  };
  const both = buildConfig(warp, opera, proton, null, ztDev);
  const y = both.yaml;
  const gs = [...y.matchAll(/^  - name: (.+)$/gm)].map((m) => m[1]);
  const entryNames = [...y.matchAll(/^  - name: (\S+)\n    type: masque$/gm)].map((m) => m[1]);
  const nodeBlock = (n) => y.split(`  - name: ${n}\n`)[1].split("\n  - name:")[0];

  t(`并存时接入点 ${both.entries} 个 (免费 57 + ZT 14)`, both.entries === 71);
  t(`免费边缘 ${both.freeEdges} 个`, both.freeEdges === 57);
  t(`团队边缘 ${both.teamEdges} 个`, both.teamEdges === 14);
  t(`组合 ${both.combos} 个 (2 落地 x 10 精选首跳)`, both.combos === 20);
  t("三族的直连组都在",
    gs.includes("ZT团队边缘") && gs.includes("WARP直连"));
  t("三个聚合组都在",
    gs.includes("⚡ 聚合") && gs.includes("⚡ 聚合ZT") && gs.includes("⚡ 聚合WARP"));

  // 密钥不能串族。这是本轮修的核心 bug：
  // 免费边缘节点必须用 consumer 密钥，团队边缘必须用 ZT 密钥。
  t("免费边缘节点用 consumer 密钥",
    nodeBlock("198.1-443").includes(`private-key: ${warp.privateKey}`));
  t("团队边缘节点用 ZT 密钥",
    nodeBlock("ZT-197.1-443").includes(`private-key: ${ztDev.privateKey}`));
  const ztKeyLeak = entryNames.filter((n) => !n.startsWith("ZT-") &&
    nodeBlock(n).includes(ztDev.privateKey)).length;
  t(`ZT 密钥只出现在 ZT- 节点上${ztKeyLeak ? " 泄漏 " + ztKeyLeak + " 处" : ""}`,
    ztKeyLeak === 0);

  // 团队边缘节点必须是 197.x + 带 ZT SNI
  const ztEntries = entryNames.filter((n) => n.startsWith("ZT-"));
  t(`ZT- 前缀节点 ${ztEntries.length} 个`, ztEntries.length === 14);
  t("团队边缘走 197.x", nodeBlock("ZT-197.1-443").includes("162.159.197"));
  t("团队边缘用 zt-masque SNI",
    nodeBlock("ZT-197.1-443").includes("zt-masque.cloudflareclient.com"));

  // ZT 必须覆盖官方防火墙文档列出的全部回退端口。用户报「ZT 只有两个能用」
  // 的直接原因就是这里只有 443/8443 —— 一个端口被链路掐掉就塌一半。
  // 文档：MASQUE ingress 162.159.197.0/24，默认 443，回退
  // 500 / 1701 / 4500 / 4443 / 8443 / 8095。
  for (const port of [443, 500, 1701, 4500, 4443, 8443, 8095]) {
    t(`ZT 有 ${port} 端口节点`,
      ztEntries.includes(`ZT-197.1-${port}`) && ztEntries.includes(`ZT-197.2-${port}`));
  }

  // 免费族的「官方域名」节点曾经误用团队版 SNI（zt-masque），
  // 消费版密钥配团队版 SNI 边缘直接拒绝 —— 那个节点是恒死的。
  // 两族 SNI 分工必须清楚：消费版 -> consumer-masque，团队版 -> zt-masque。
  const official = nodeBlock("官方域名");
  t("官方域名节点用消费版 SNI",
    official.includes("consumer-masque.cloudflareclient.com"));
  t("官方域名节点没用团队版 SNI", !official.includes("zt-masque.cloudflareclient.com"));
  // 免费边缘其余节点不写 sni，靠 mihomo 默认值（就是 consumer-masque）
  t("免费边缘节点不误写团队 SNI",
    !nodeBlock("198.1-443").includes("cloudflareclient.com"));

  // 节点选择里三族都能选到
  const sel = y.split("  - name: 🚀 节点选择")[1].split("\n  - name:")[0];
  t("节点选择含 ZT团队边缘", sel.includes("ZT团队边缘"));
  t("节点选择含 WARP直连", sel.includes("WARP直连"));
  t("节点选择含地区线路", sel.includes("亚洲线路"));

  // ZT团队边缘 组成员都是 ZT- 节点，不能混进免费边缘
  const ztGroup = y.split("  - name: ZT团队边缘")[1].split("\n  - name:")[0];
  const ztMembers = [...ztGroup.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t(`ZT组 ${ztMembers.length} 个成员`, ztMembers.length === 14);
  t("ZT组成员都是 ZT- 前缀", ztMembers.every((m) => m.startsWith("ZT-")));
  t("ZT组成员都在 proxies 里", ztMembers.every((m) => entryNames.includes(m)));

  // WARP直连 组只收免费边缘，不能混进 ZT 节点
  const wgGroup = y.split("  - name: WARP直连")[1].split("\n  - name:")[0];
  const wgMembers = [...wgGroup.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t(`WARP直连 ${wgMembers.length} 个成员全是免费边缘`,
    wgMembers.length === 57 && wgMembers.every((m) => !m.startsWith("ZT-")));

  // 落地首跳必须横跨两族：任何一族整体挂掉时，另一半落地照样能用。
  // 以前是 dialerPool = teamEntries，全部落地压在 ZT 那 4 个上。
  const pdp = [...y.matchAll(/type: wireguard[\s\S]*?dialer-proxy: (\S+)/g)].map((m) => m[1]);
  t(`Proton 首跳 ${pdp.length} 个`, pdp.length === 3);
  t("Proton 首跳全是 IPv4 接入点",
    pdp.every((d) => !d.startsWith("v6-") && entryNames.includes(d)));
  t("Proton 首跳跨两族（不是全压在 ZT 上）",
    pdp.some((d) => d.startsWith("ZT-")) && pdp.some((d) => !d.startsWith("ZT-")));
  t("首跳按 ZT/免费 交错",
    pdp[0].startsWith("ZT-") && !pdp[1].startsWith("ZT-") && pdp[2].startsWith("ZT-"));

  // 只有 ZT 时落地也必须有首跳，不能配出 dialer-proxy 悬空的节点
  const soloPdp = [...solo.yaml.matchAll(/type: wireguard[\s\S]*?dialer-proxy: (\S+)/g)];
  t("只有 ZT 时落地首跳不为空（没有 Proton 就没有）", soloPdp.length === 0);
  const soloWarp = buildConfig(null, opera, proton, null, ztDev);
  const soloPdp2 = [...soloWarp.yaml.matchAll(/type: wireguard[\s\S]*?dialer-proxy: (\S+)/g)].map((m) => m[1]);
  t(`只有 ZT 时 Proton 首跳 ${soloPdp2.length} 个全走团队边缘`,
    soloPdp2.length === 3 && soloPdp2.every((d) => d.startsWith("ZT-")));

  // 聚合组只收 IPv4 接入点，混进 v6 在纯 IPv4 机器上会 network is unreachable
  const agg = y.split("  - name: ⚡ 聚合\n")[1].split("\n  - name:")[0];
  const aggM = [...agg.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t(`聚合 ${aggM.length} 个成员 = 免费29 + ZT14`,
    aggM.length === 43 && aggM.every((m) => !m.startsWith("v6-") && entryNames.includes(m)));
  const aggZt = y.split("  - name: ⚡ 聚合ZT\n")[1].split("\n  - name:")[0];
  const aggZtM = [...aggZt.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t("⚡ 聚合ZT 只收 ZT 节点", aggZtM.length === 14 && aggZtM.every((m) => m.startsWith("ZT-")));
  const aggWarp = y.split("  - name: ⚡ 聚合WARP\n")[1].split("\n  - name:")[0];
  const aggWarpM = [...aggWarp.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t(`⚡ 聚合WARP 只收免费边缘 ${aggWarpM.length} 个`,
    aggWarpM.length === 29 && aggWarpM.every((m) => !m.startsWith("ZT-")));

  // 流媒体组要能一键切到单族聚合（定位「到底哪一族慢」）
  const stream = y.split("  - name: 🎬 流媒体\n")[1].split("\n  - name:")[0];
  t("流媒体能选 ⚡ 聚合ZT", stream.includes("- ⚡ 聚合ZT"));
  t("流媒体能选 ⚡ 聚合WARP", stream.includes("- ⚡ 聚合WARP"));

  // 悬空引用（含 ZT + Proton 分组）。groups 要从同一份配置取，不能拿
  // 没 Proton 那份的 gs 来对，否则 Proton线路/Proton-日本 这些会被误判悬空。
  // 所有 `  - name:` 行都要算进 defined：组定义 + 块式代理定义（Proton 的
  // `name: "日本1"` 带引号，refs 里成员行去掉引号，两边要统一才能对上）。
  const gs2 = [...y.matchAll(/^  - name: (.+)$/gm)]
    .map((m) => m[1].replace(/^"(.+)"$/, "$1"));
  const gsec = y.slice(y.indexOf("proxy-groups:"), y.indexOf("rule-providers:"));
  const refs = [...gsec.matchAll(/^      - "?([^"\n]+)"?$/gm)].map((m) => m[1].trim());
  const names = [...y.matchAll(/^  - \{name: "([^"]+)"/gm)].map((m) => m[1]);
  const def = new Set([...gs2, ...names, ...entryNames, "DIRECT", "REJECT"]);
  const dang = [...new Set(refs.filter((r) => !def.has(r)))];
  t(`并存配置无悬空引用${dang.length ? " (" + dang.slice(0, 3) + ")" : ""}`, dang.length === 0);

  // consumer WARP（不传 zeroTrust）绝不能冒出团队边缘。
  // 只看真正的节点定义（server: 162.159.197），不看注释里的说明文字。
  const consumer = buildConfig(warp, opera);
  // 按**组定义**匹配，不按子串 —— 头部注释里出现「ZT团队边缘」四个字
  // 不算，用户看到的排查指引里本来就该提它。
  t("免费 WARP 不该有 ZT团队边缘 组", !/^  - name: ZT团队边缘$/m.test(consumer.yaml));
  t("免费 WARP 不该有 197.x 节点定义",
    !/server: 162\.159\.197/.test(consumer.yaml));
  t("免费 WARP 标记 ZT 关", consumer.zeroTrust === false && consumer.teamEdges === 0);
  t(`免费 WARP 接入点 ${consumer.entries} 个`, consumer.entries === 57);
  t("免费 WARP 不该有 ⚡ 聚合ZT 组", !consumer.yaml.includes("⚡ 聚合ZT"));

  // 两份设备都缺时必须明确报错，不能返回一份没有代理的配置
  let threw = false;
  try { buildConfig(null, opera, null, null, null); } catch { threw = true; }
  t("两份设备都缺时报错", threw);
}

// 调优项：关 QUIC / 出口 IP 敏感域名 / 自动选择不再套娃 / DNS 不吃 AAAA
{
  const y = buildConfig(warp, opera).yaml;
  const gs = [...y.matchAll(/^  - name: (.+)$/gm)].map((m) => m[1]);
  const entryNames = [...y.matchAll(/^  - name: (\S+)\n    type: masque$/gm)].map((m) => m[1]);

  // QUIC 两连招，必须排在全部规则最前面，且顺序不能颠倒：
  //   1) 国内 UDP 443 放行直连 —— B站/微信/抖音/淘宝/支付宝 全靠 QUIC，
  //      一刀切 REJECT 等于让它们每次先失败一次再回退 TCP，手机上就是
  //      「一打开就转圈」。这条只匹配 UDP，不会把该代理的流量放走。
  //   2) 其余（境外）QUIC 交给 🚫 QUIC 组。MASQUE 隧道里再跑 QUIC 等于
  //      双层 QUIC，Google 系会一直转圈；拦掉后立刻拿到拒绝、迅速回退 TCP。
  const rulesBlock = y.slice(y.indexOf("\nrules:\n") + "\nrules:\n".length);
  const ruleL = rulesBlock.split("\n");
  t("第一条是国内 QUIC 放行直连",
    ruleL[0].includes("AND,((NETWORK,UDP),(DST-PORT,443),(GEOSITE,cn)),DIRECT"));
  t("第二条是关境外 QUIC",
    ruleL[1].includes("AND,((NETWORK,UDP),(DST-PORT,443)),🚫 QUIC"));
  t("有 🚫 QUIC 组", gs.includes("🚫 QUIC"));

  // 测速脚本靠这条量真实吞吐，落到直连就量成自家宽带了
  t("测速域名钉走代理",
    y.includes("DOMAIN-SUFFIX,speed.cloudflare.com,🚀 节点选择"));

  // Play 的下载 CDN 是最常漏的一环：商店能打开但装不上，就是这几条没走代理
  const playMust = ["play.google.com", "play.googleapis.com", "android.clients.google.com",
                    "dl.google.com", "gvt1.com"];
  const playMiss = playMust.filter((d) => !y.includes(`DOMAIN-SUFFIX,${d},🌐 落地出口`));
  t(`Play 商店+下载CDN 走落地出口${playMiss.length ? " 缺:" + playMiss : ""}`,
    playMiss.length === 0);
  const wikiMiss = ["wikipedia.org", "wikimedia.org"].filter(
    (d) => !y.includes(`DOMAIN-SUFFIX,${d},🌐 落地出口`));
  t(`维基媒体走落地出口${wikiMiss.length ? " 缺:" + wikiMiss : ""}`, wikiMiss.length === 0);

  // 内联规则必须排在 RULE-SET 之前，否则会被上游更宽的条目抢先命中
  const rs = y.indexOf("  - RULE-SET,");
  const sens = y.indexOf("  - DOMAIN-SUFFIX,play.google.com,🌐 落地出口");
  t("敏感域名规则排在 RULE-SET 前", sens > 0 && sens < rs);

  // 🌐 落地出口 只允许引用真实存在的组，否则内核直接加载失败
  t("有 🌐 落地出口 组", gs.includes("🌐 落地出口"));
  const land = y.split("  - name: 🌐 落地出口")[1].split("\n  - name:")[0];
  const landMembers = [...land.matchAll(/^      - (.+)$/gm)].map((m) => m[1].trim());
  t("落地出口含地区线路", land.includes("亚洲线路") && land.includes("欧洲线路"));
  t("落地出口成员都是已定义的组",
    landMembers.filter((m) => m !== "DIRECT").every((m) => gs.includes(m)));

  // ⚡ 聚合：同一个 WARP 账号出口 IP 相同，分散连接是安全的；
  // 但只收 IPv4 接入点，混进 v6 在纯 IPv4 机器上会 network is unreachable
  t("有 ⚡ 聚合 组", gs.includes("⚡ 聚合"));
  const agg = y.split("  - name: ⚡ 聚合")[1].split("\n  - name:")[0];
  t("聚合是 load-balance", /type: load-balance/.test(agg));
  const aggMembers = [...agg.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t(`聚合 ${aggMembers.length} 个成员全是 IPv4 接入点`,
    aggMembers.length > 0 &&
    aggMembers.every((m) => !m.startsWith("v6-") && entryNames.includes(m)));

  // ♻️ 自动选择：不能再是 url-test 套 url-test。嵌套组的延迟取的是子组
  // 当前选中节点的旧值，不刷新就一直是旧值 —— 「挑不到最快」的根因。
  const auto = y.split("  - name: ♻️ 自动选择")[1].split("\n  - name:")[0];
  const autoMembers = [...auto.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t(`自动选择 ${autoMembers.length} 个成员都是真实接入点`,
    autoMembers.length > 0 && autoMembers.every((m) => entryNames.includes(m)));
  t("自动选择不再含组名",
    !auto.includes("      - 亚洲线路") && !autoMembers.includes("亚洲线路"));
  t("自动选择关掉 lazy", /lazy: false/.test(auto));
  // 但成员必须是**精选池**，不能是全量：手机上并发三十多次 MASQUE 握手
  // 会被系统/电量策略限制，测不完的直接标红 —— 用户看到的就是
  // 「可用节点太少」，开机后还卡一阵。精选池只留代表性端口。
  t(`自动选择用精选池 ${autoMembers.length} 个 < 全量 ${aggMembers.length} 个`,
    autoMembers.length > 0 && autoMembers.length < aggMembers.length);
  t("精选池只含 443/4443/8443/8095",
    autoMembers.every((m) => {
      const mm = /-(\d+)$/.exec(m);
      return !mm || [443, 4443, 8443, 8095].includes(Number(mm[1]));
    }));

  // 唯一保留全量接入点（含 IPv6）的组，必须关掉 eager 测速：
  // 57 个 MASQUE 节点全测在手机上是灾难，切到这组时再测即可。
  const warpG = y.split("  - name: WARP直连")[1].split("\n  - name:")[0];
  t("WARP直连（全量）改成按需测速",
    /type: url-test/.test(warpG) && /lazy: true/.test(warpG));
  const warpGMembers = [...warpG.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t(`WARP直连仍是全量 ${warpGMembers.length} 个`,
    warpGMembers.length > aggMembers.length);

  // DNS 不能回答 AAAA：本地 IPv6 出口烂的时候，返回 AAAA 会让客户端
  // 优先往 v6 上撞，表现就是「延迟不高但打不开」
  const dnsBlock = y.slice(y.indexOf("\ndns:\n"), y.indexOf("\nproxies:\n"));
  t("DNS 关掉 IPv6", /^  ipv6: false$/m.test(dnsBlock));
  t("顶层 IPv6 保留（v6 接入点还要能用）", /^ipv6: true$/m.test(y));
  t("AI 域名钉境外 DNS", dnsBlock.includes("'+.openai.com':"));

  // 🎬 流媒体：4K 视频是持续几十 Mbps 的单条 UDP 流，也是 QoS 最先打击的
  // 目标；网页是几百个短连接，被压一点感觉不到。拆成独立出口，两条流
  // 落在不同接入点上互不抢。
  t("有 🎬 流媒体 组", gs.includes("🎬 流媒体"));
  t("有 🎬 流媒体自动 组", gs.includes("🎬 流媒体自动"));
  const stream = y.split("  - name: 🎬 流媒体\n")[1].split("\n  - name:")[0];
  t("流媒体是 select 组", /type: select/.test(stream));
  const streamMembers = [...stream.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t(`流媒体 ${streamMembers.length} 个成员都是真实接入点`,
    streamMembers.length > 0 && streamMembers.every((m) => entryNames.includes(m)));
  // 默认出口不能是 load-balance：部分手机端内核对「select 组里嵌
  // load-balance」支持不全，那个成员一失效整组就哑了，表现正是
  // 「手机端 YouTube 一直转圈、电脑上却正常」。
  // 现在的默认是 🛟 流媒体兜底（fallback），它自己也不再嵌 load-balance，
  // 整条默认链的这一条不变量在下面「兜底链不含 load-balance 组」守。
  t("流媒体默认出口是兜底链，不嵌 load-balance",
    stream.includes("      - 🛟 流媒体兜底") &&
    stream.indexOf("- 🛟 流媒体兜底") < stream.indexOf("- ⚡ 聚合"));
  // CF 的出口 IP 被 Google 判成机房限流时，得能在流媒体组里直接换出口
  t("流媒体含能换出口的落地组",
    stream.includes("      - 🌐 落地出口") &&
    stream.includes("      - 📹 油管视频") &&
    /^      - DIRECT$/m.test(stream));
  t("流媒体组的组名引用都真实存在",
    [...stream.matchAll(/^      - ([^\s"].+)$/gm)].map((m) => m[1].trim())
      .filter((m) => m !== "DIRECT")
      .every((m) => gs.includes(m)));
  const streamAuto = y.split("  - name: 🎬 流媒体自动")[1].split("\n  - name:")[0];
  const streamAutoMembers = [...streamAuto.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t("流媒体自动成员都是真实接入点",
    streamAutoMembers.length > 0 && streamAutoMembers.every((m) => entryNames.includes(m)));
  t("流媒体自动关掉 lazy", /type: url-test/.test(streamAuto) && /lazy: false/.test(streamAuto));
  t(`流媒体自动也用精选池 ${streamAutoMembers.length} 个 < 全量 ${aggMembers.length} 个`,
    streamAutoMembers.length > 0 && streamAutoMembers.length < aggMembers.length);

  // 规则集只盖到 googlevideo/nflx 主域，这些拉流 CDN 全在外面 ——
  // 漏掉就回落漏网之鱼，跟着默认节点走了
  const streamMust = ["googlevideo.com",
                      "dssott.com", "aiv-cdn.net", "ttvnw.net",
                      "fast.com", "speedtest.net"];
  const streamMiss = streamMust.filter((d) => !y.includes(`DOMAIN-SUFFIX,${d},🎬 流媒体`));
  t(`流媒体域名走 🎬 流媒体${streamMiss.length ? " 缺:" + streamMiss : ""}`,
    streamMiss.length === 0);
  const streamRule = y.indexOf("  - DOMAIN-SUFFIX,googlevideo.com,🎬 流媒体");
  t("流媒体规则排在 RULE-SET 前", streamRule > 0 && streamRule < rs);

  // MATCH 必须在 GEOIP,CN 之后。放前面会让所有国内 IP 走不到直连分支，
  // 全被拽进代理 —— 看视频的带宽先被自己的路由吃掉。
  const ruleLines = rulesBlock.split("\n").map((l) => l.trim().replace(/^- /, "")).filter(Boolean);
  t("最后一条是 MATCH", ruleLines[ruleLines.length - 1].startsWith("MATCH,"));
  const matchIdx = ruleLines.findIndex((l) => l.startsWith("MATCH,"));
  const cnIdx = ruleLines.findIndex((l) => l.startsWith("GEOIP,CN"));
  t("MATCH 排在 GEOIP,CN 之后", cnIdx >= 0 && matchIdx > cnIdx);

  const dupRules = ruleLines.filter((l, i) => ruleLines.indexOf(l) !== i);
  t(`规则无重复${dupRules.length ? " 重复:" + dupRules.slice(0, 3) : ""}`,
    dupRules.length === 0);
}

// ---- 备用免费设备（备胎）：同一族里多把密钥，主力被 CF 清掉还有活的 ----
// 起因：用户报「warp 的节点全死了，只有 ZT 两个能用」。免费族 57 个节点
// 全挂在**同一把密钥**上，那台设备一旦被 CF 删除/吊销，整族瞬间全死，
// 客户端只能看到一片超时。备胎就是给这一族加冗余。
{
  const ztDev = {
    privateKey: "ZTKEY", peerPublicKey: "ZTPUB",
    ipv4: "172.16.0.9", ipv6: "2606:4700:110::9",
    deviceId: "z", registeredAt: new Date().toISOString(),
    zeroTrust: true, accountType: "team",
  };
  const alt1 = { ...warp, privateKey: "ALT1_PRIV", peerPublicKey: "ALT1_PUB",
                 ipv4: "172.16.1.2", ipv6: "2606:4700:110:1::2", deviceId: "a1" };
  const alt2 = { ...warp, privateKey: "ALT2_PRIV", peerPublicKey: "ALT2_PUB",
                 ipv4: "172.16.2.2", ipv6: "2606:4700:110:2::2", deviceId: "a2" };

  const r = buildConfig(warp, opera, null, null, ztDev, [alt1, alt2]);
  const yy = r.yaml;
  const names = [...yy.matchAll(/^  - name: (\S+)\n    type: masque$/gm)].map((m) => m[1]);
  const nb = (n) => yy.split(`  - name: ${n}\n`)[1].split("\n  - name:")[0];
  const mem = (g) => [...yy.split(`  - name: ${g}\n`)[1].split("\n  - name:")[0]
    .matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);

  t(`备胎台数 ${r.extraDevices}`, r.extraDevices === 2);
  t(`备胎节点 ${r.extraEdges} 个 (2 台 x 8)`, r.extraEdges === 16);
  t("主力接入点数没被备胎污染", r.freeEdges === 57);
  t("备胎节点带 W2-/W3- 前缀",
    names.includes("W2-198.1-443") && names.includes("W3-199.2-8095"));
  t("备胎用各自的密钥",
    nb("W2-198.1-443").includes("private-key: ALT1_PRIV") &&
    nb("W3-198.1-443").includes("private-key: ALT2_PRIV"));

  // 三把密钥互不相同。串了就等于没有冗余
  const keys = ["198.1-443", "W2-198.1-443", "W3-198.1-443"]
    .map((n) => (nb(n).match(/private-key: (\S+)/) || [])[1]);
  t(`主力/备胎三把密钥互不相同 (${keys.join("/")})`, new Set(keys).size === 3);
  t("备胎密钥没混进 ZT 族",
    names.filter((n) => n.startsWith("ZT-")).every((n) => !nb(n).includes("ALT")));

  // 备胎只出 443 / 8095，不出全量端口、不出 v6、不出官方域名
  t("备胎只出 443 / 8095",
    names.includes("W2-198.1-443") && names.includes("W2-198.1-8095") &&
    !names.includes("W2-198.1-500") && !names.includes("W2-198.1-4443"));
  t("备胎不出 v6 节点", !names.some((n) => /^W\d-v6-/.test(n)));
  t("备胎不出官方域名节点", !names.includes("W2-官方域名"));

  // 自动优选必须横跨三族 —— 这是本轮的核心：主力一死，池子里还有活的
  const pick = mem("♻️ 自动选择");
  t(`自动选择 ${pick.length} 个成员（含备胎）`, pick.length > 0);
  t("自动选择覆盖主力免费设备", pick.some((m) => /^19[89]\.1-/.test(m)));
  t("自动选择覆盖备胎", pick.some((m) => m.startsWith("W2-")));
  t("自动选择覆盖 ZT 团队边缘", pick.some((m) => m.startsWith("ZT-")));
  t("自动选择池子压在 41 以内（手机测速预算）", pick.length <= 41);

  // 族级组要把备胎算进去
  t("聚合WARP 含备胎", mem("⚡ 聚合WARP").some((m) => m.startsWith("W2-")));
  const wg = mem("WARP直连");
  t(`WARP直连 ${wg.length} 个 = 主力 57 + 备胎 16`,
    wg.length === 73 && wg.some((m) => m.startsWith("W3-")));
  t("WARP直连 不含 ZT 节点", wg.every((m) => !m.startsWith("ZT-")));

  // 主力注册失败时，光靠备胎也要能出一份能用的配置
  const onlyAlt = buildConfig(null, opera, null, null, null, [alt1]);
  t(`没有主力设备时靠备胎也能生成 ${onlyAlt.entries} 个接入点`, onlyAlt.entries === 8);
  t(`只有备胎时组合 ${onlyAlt.combos} 个 (8 x 2)`, onlyAlt.combos === 16);
  t("只有备胎时有 WARP直连 组", onlyAlt.yaml.includes("  - name: WARP直连\n"));

  // 带 zeroTrust 标记的设备塞进备胎数组要被忽略（那是 ZT，不是备胎）
  const bad = buildConfig(warp, opera, null, null, null, [{ ...alt1, zeroTrust: true }]);
  t("ZT 设备混进备胎数组被忽略", bad.extraDevices === 0 && bad.extraEdges === 0);
  // 没有 privateKey 的残废设备也要被丢掉，不能生成空壳节点
  const junk = buildConfig(warp, opera, null, null, null,
    [{ privateKey: "", ipv4: "1.1.1.1" }]);
  t("残废备胎设备被丢掉", junk.extraDevices === 0);

  // 上限 3 台；第 3 台之后不进精选池（保护手机测速预算）
  const many = buildConfig(warp, opera, null, null, null,
    [alt1, alt2, { ...alt1, privateKey: "A3" }, { ...alt1, privateKey: "A4" }]);
  t("备胎上限 3 台", many.extraDevices === 3);
  const manyPick = [...many.yaml
    .split("  - name: ♻️ 自动选择\n")[1].split("\n  - name:")[0]
    .matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  t("只有第 1 台备胎的 443 进自动测速池（测速不抢视频带宽）",
    manyPick.some((m) => m.startsWith("W2-")) &&
    !manyPick.some((m) => m.startsWith("W3-")) &&
    manyPick.filter((m) => m.startsWith("W2-")).every((m) => m.endsWith("-443")));
}

// ---- 拥塞控制档位 ----
//
// 起因：用户问「能不能让我一直用上超高网速的节点」。换节点只是换一条链路，
// 而链路上能跑多快由**拥塞控制算法**决定。mihomo 的 masque 出站认
// congestion-controller / cwnd / bbr-profile 三个键
// （adapter/outbound/masque.go 的 MasqueOption，最终落到
// transport/tuic/common/congestion.go 的 SetCongestionController）。
// 不写这三个键 = 走 quic-go 内核默认 Cubic —— Cubic 把丢包直接当拥塞信号，
// 手机上（尤其跨境 + 晚高峰）一丢包就砍窗口，单流速度上不去。
// 这里守死两件事：默认档必须真的下发 BBR；cubic 档必须一条都不下发
// （它是「完全恢复原状」的回退键，多一个键就不算回退了）。
{
  const nodes = (y) => [...y.matchAll(/^  - name: (\S+)\n    type: masque$/gm)].map((m) => m[1]);
  const blocks = (y) => {
    const out = [];
    const lines = y.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (/^  - name: \S+$/.test(lines[i]) && lines[i + 1] === "    type: masque") {
        const b = [];
        for (let j = i + 1; j < lines.length; j++) {
          if (/^  - name: /.test(lines[j])) break;
          b.push(lines[j]);
        }
        out.push({ name: lines[i].slice("  - name: ".length), body: b.join("\n") });
      }
    }
    return out;
  };

  t("DEFAULT_CC 是 standard（默认不能用最激进的那档）", DEFAULT_CC === "standard");
  t("三个档位齐全", ["extreme", "standard", "cubic"].every((k) => k in CC_PRESETS));

  // ---- 默认档（不传 opts）----
  {
    const r = buildConfig(warp, opera);
    const bs = blocks(r.yaml);
    t(`默认档下发到全部 ${bs.length} 个接入点`,
      bs.length === nodes(r.yaml).length && bs.length > 0);
    t("默认档每条都有 congestion-controller: bbr",
      bs.every((b) => b.body.includes("congestion-controller: bbr")));
    t("默认档 cwnd = 64（单位是包，不是字节）",
      bs.every((b) => b.body.includes("cwnd: 64")));
    t("默认档 bbr-profile = standard",
      bs.every((b) => b.body.includes("bbr-profile: standard")));
    t("返回值带上档位名和标签", r.cc === "standard" && r.ccLabel === "标准");
    t("头部注释声明了当前档位", /拥塞控制：全部 MASQUE 接入点走「标准」档/.test(r.yaml));
  }

  // ---- 极速档 ----
  {
    const r = buildConfig(warp, opera, null, null, null, [], { cc: "extreme" });
    const bs = blocks(r.yaml);
    t("极速档 cwnd = 128", bs.every((b) => b.body.includes("cwnd: 128")));
    t("极速档 profile = aggressive",
      bs.every((b) => b.body.includes("bbr-profile: aggressive")));
    t("极速档返回值正确", r.cc === "extreme" && r.ccLabel === "极速");
  }

  // ---- 回退档：一条都不许下发 ----
  {
    const r = buildConfig(warp, opera, null, null, null, [], { cc: "cubic" });
    t("回退档一个节点都不带 congestion-controller（= 完全恢复原状）",
      !r.yaml.includes("congestion-controller"));
    t("回退档也不带 cwnd / bbr-profile",
      !r.yaml.includes("cwnd:") && !r.yaml.includes("bbr-profile"));
    t("回退档头部注释写的是「不下发」", /不下发，用内核默认 Cubic/.test(r.yaml));
  }

  // ---- 三族都得带上：免费边缘、ZT 团队边缘、备胎 ----
  {
    const zt = { ...warp, zeroTrust: true, deviceId: "z" };
    const r = buildConfig(warp, opera, null, null, zt, [{ ...warp, privateKey: "P2" }],
                          { cc: "extreme" });
    const bs = blocks(r.yaml);
    const free = bs.filter((b) => !b.name.startsWith("ZT-") && !b.name.startsWith("W"));
    const team = bs.filter((b) => b.name.startsWith("ZT-"));
    const bak = bs.filter((b) => b.name.startsWith("W2-"));
    t(`三族都在（免费 ${free.length} / ZT ${team.length} / 备胎 ${bak.length}）`,
      free.length > 0 && team.length > 0 && bak.length > 0);
    t("免费边缘带上了档位", free.every((b) => b.body.includes("cwnd: 128")));
    t("ZT 团队边缘带上了档位", team.every((b) => b.body.includes("cwnd: 128")));
    t("备胎带上了档位", bak.every((b) => b.body.includes("cwnd: 128")));
    t("官方域名节点也带上（它以前恒死，现在连 CC 也要一致）",
      bs.find((b) => b.name === "官方域名").body.includes("bbr-profile: aggressive"));
  }

  // ---- 脏输入不许把整份配置搞崩 ----
  {
    let r = null;
    try { r = buildConfig(warp, opera, null, null, null, [], { cc: "no-such-cc" }); }
    catch (e) { t("非法档位不该抛错: " + e.message, false); }
    t("非法档位静默退回默认档", !!r && r.cc === "standard");
    let r2 = null;
    try { r2 = buildConfig(warp, opera, null, null, null, [], { cc: 12345 }); }
    catch { /* 期望不抛 */ }
    t("非字符串档位也退回默认档", !!r2 && r2.cc === "standard");
  }

  // ---- 选点灵敏度：这才是「一直跑在最快节点上」的执行部分 ----
  const grpDef = (y, name) => {
    const i = y.indexOf(`  - name: ${name}\n`);
    return i < 0 ? "" : y.slice(i, y.indexOf("\n  - name:", i + 10));
  };
  {
    // 带上 ZT 才测得到 ZT团队边缘 那一组
    const zt = { ...warp, zeroTrust: true, deviceId: "zt-x" };
    const r = buildConfig(warp, opera, null, null, zt, [], { cc: "standard" });
    const auto = grpDef(r.yaml, "♻️ 自动选择");
    const stream = grpDef(r.yaml, "🎬 流媒体自动");
    const zg = grpDef(r.yaml, "ZT团队边缘");

    t("♻️ 自动选择 每 90 秒重测一轮", /interval: 90/.test(auto));
    t("♻️ 自动选择 换手阈值 15ms", /tolerance: 15/.test(auto));
    t("♻️ 自动选择 2 秒不回就判失败", /timeout: 2000/.test(auto));
    t("♻️ 自动选择 开机即测（lazy:false）", /lazy: false/.test(auto));
    // max-failed-times 故意是 2 而不是 1：设成 1 时一次抖动就把好节点标死，
    // 多节点同时抖动会让整组「看着全死」—— 那正是用户抱怨过的现象
    t("♻️ 自动选择 max-failed-times 是 2（不是 1）", /max-failed-times: 2/.test(auto));

    // 这一组后来**故意改慢了**：视频是一条长连接，换出口会作废
    // googlevideo 里已按 IP 签名的分片地址。所以它要「粘」，只在探测
    // 判定不合格时才换。下面是完整的不变量断言（探测点档位一起守）。
    t("🎬 流媒体自动 粘性 300s / 150ms（不是 90s / 10ms）",
      /interval: 300/.test(stream) && /tolerance: 150/.test(stream));
    t("ZT团队边缘 180s / 15ms（少测速，多留带宽给视频）",
      /interval: 180/.test(zg) && /tolerance: 15/.test(zg));
    t("ZT团队边缘 也开机即测", /lazy: false/.test(zg));

    // 参数越收越紧，但池子不能跟着变大 —— 手机上并发握手次数是硬预算。
    // 历史上 127 次并发把手机打崩过，所以这里守一个上限。
    const pick = [...auto.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
    t(`自动选择池 ${pick.length} 个，仍在手机并发预算内（<=41）`,
      pick.length > 0 && pick.length <= 41);
    t("自动选择池跨两族（免费边缘 + ZT 团队边缘）",
      pick.some((n) => n.startsWith("ZT-")) && pick.some((n) => !n.startsWith("ZT-")));
  }
  {
    // 只有免费设备时，池子就是 4 个精选端口 x 4 个 IPv4 + 官方域名 = 17
    const r = buildConfig(warp, opera, null, null, null, [], { cc: "standard" });
    const pick = [...grpDef(r.yaml, "♻️ 自动选择")
      .matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
    t(`只有免费设备时池子 ${pick.length} 个（精选端口，不测 IPv6）`, pick.length === 17);
    t("池子里有「官方域名」那条兜底", pick.includes("官方域名"));
  }
}

// ---- WARP+ 标记：节点名的 "W+ " 前缀 ----
//
// 背景：WARP+ 是**账号属性**，不是一个单独的节点 —— 绑上授权码之后免费边缘
// 那一族整族改走 CF 的 Argo 优质骨干。客户端里原本没有任何视觉线索，用户
// 会一直找「WARP+ 那一组」，线上被这么问过。所以主力那族的节点名统一加
// "W+ " 前缀，绑上就能看见、绑不上就看不见。
//
// 这里守住四件事：
//   1. 默认（没绑）名字一个都不改 —— 老订阅、老配置的行为必须完全不变；
//   2. 绑上后**整族**都带前缀，包括「官方域名」那个节点；
//   3. 备胎（另一台账号）和 ZT（团队密钥）**不带** —— 授权码不覆盖它们，
//      给它们加前缀等于骗用户「备胎也走 Argo」；
//   4. 前缀不能影响测速池大小 —— 手机上并发握手次数是硬预算。
{
  const namesOf = (y) => [...y.matchAll(/^  - name: (.+)\n    type: masque$/gm)]
    .map((m) => m[1]);
  const nb = (y, n) => {
    const i = y.indexOf(`  - name: ${n}\n`);
    return i < 0 ? "" : y.slice(i, y.indexOf("\n  - name:", i + 10));
  };
  const pool = (y) => {
    const i = y.indexOf("  - name: ♻️ 自动选择\n");
    const seg = y.slice(i, y.indexOf("\n  - name:", i + 10));
    return [...seg.matchAll(/^      - "([^"]+)"$/gm)].map((m) => m[1]);
  };

  const plus = buildConfig(warp, opera, null, null, null, [], { warpPlus: true });
  const off = buildConfig(warp, opera, null, null, null, [], { warpPlus: false });
  const dflt = buildConfig(warp, opera, null, null, null, []);

  t("warpPlus:true 时统计里 warpPlus 为 true", plus.warpPlus === true);
  t("warpPlus:false 时统计里 warpPlus 为 false", off.warpPlus === false);
  t("默认不传时 warpPlus 为 false", dflt.warpPlus === false);
  t("默认时节点名里一个 W+ 都没有（老行为不变）", !off.yaml.includes("W+"));
  t("默认时接入点仍是 57 个", off.entries === 57);

  const pn = namesOf(plus.yaml);
  t("免费边缘整族带 W+ 前缀（IPv4 和 IPv6 都带）",
    pn.includes("W+ 198.1-443") && pn.includes("W+ v6-103-1-443"));
  t("「官方域名」节点也带前缀", pn.includes("W+ 官方域名"));
  t(`WARP+ 时接入点还是 57 个（只改名，不加节点）`, plus.entries === 57);
  t(`带 W+ 的节点正好 ${plus.freeEdges} 个（= 免费边缘全族）`,
    pn.filter((n) => n.startsWith("W+ ")).length === plus.freeEdges);
  t("W+ 节点用的还是同一把消费版密钥",
    nb(plus.yaml, "W+ 198.1-443").includes(`private-key: ${warp.privateKey}`));
  t("W+ 节点仍不写 sni（沿用内核默认的消费版 SNI）",
    !nb(plus.yaml, "W+ 198.1-443").includes("cloudflareclient.com"));
  t("W+ 官方域名节点用的是消费版 SNI",
    nb(plus.yaml, "W+ 官方域名").includes("consumer-masque.cloudflareclient.com"));
  t("WARP直连 组的成员名跟着改，不留悬空引用",
    /- "W\+ 198\.1-443"/.test(plus.yaml) && !/- "198\.1-443"/.test(plus.yaml));
  t("头部注释里说清了 W+ 前缀的含义", plus.yaml.includes("W+ 开头的是"));
  t("没绑时头部不出现那段说明", !off.yaml.includes("W+ 开头的是"));

  // 备胎是另一台账号、另一把密钥。一个授权码同一时间只能绑一个账号，
  // 所以它**不在** Argo 上 —— 绝不能给它加 W+。
  const alt = { privateKey: "ALT1_PRIV", peerPublicKey: "ALT1_PUB",
                ipv4: "172.16.1.2", ipv6: "2606:4700:110:1::2", deviceId: "alt" };
  const withAlt = buildConfig(warp, opera, null, null, null, [alt], { warpPlus: true });
  const an = namesOf(withAlt.yaml);
  t("备胎节点名不带 W+（它是另一台账号，码不覆盖它）",
    an.includes("W2-198.1-443") && !an.some((n) => n.startsWith("W+ W2-")));
  t("备胎仍用自己那把密钥",
    nb(withAlt.yaml, "W2-198.1-443").includes("ALT1_PRIV"));

  // ZT 是团队设备：团队密钥 + 团队 SNI，消费版授权码绑不上去
  const ztDev = { privateKey: "ZT_PRIV", peerPublicKey: "ZT_PUB",
                  ipv4: "172.16.2.2", ipv6: "2606:4700:110:2::2",
                  deviceId: "zt", zeroTrust: true };
  const withZt = buildConfig(warp, opera, null, null, ztDev, [], { warpPlus: true });
  const zn = namesOf(withZt.yaml);
  t("ZT 节点不带 W+（团队密钥不吃消费版授权码）",
    zn.includes("ZT-197.1-443") && !zn.some((n) => n.startsWith("W+ ZT-")));
  t("ZT 节点数不受影响", zn.filter((n) => n.startsWith("ZT-")).length === 14);

  // 前缀不能把测速预算撑大 —— 手机上并发握手次数卡得很死
  t("W+ 不改变自动测速池大小（手机测速预算不涨）",
    pool(plus.yaml).length === pool(off.yaml).length);
  t("自动选择池子里确实有 W+ 节点（前缀不影响按端口过滤）",
    pool(plus.yaml).includes("W+ 198.1-443"));
}

  // ---- 探测点分层 + 「一个服务族同出口」不变量 ----
  //
  // 这一块守的是「本来能用、过几天就不能用」那类故障，两条核心不变量：
  //
  //   1. 流媒体族不能再用「不带 expected-status 的宽松探测点」。
  //      内核判定「活不活」是 resp != nil && (expectedStatus == nil ||
  //      expectedStatus.Check(code))（adapter/adapter.go），也就是说不写
  //      expected-status 时**任何 HTTP 响应都算活**，403/429/302 都算。
  //      于是出口被目标站拉黑了，gstatic 照样回 204，整组全绿，
  //      自动选择**永远不换手** —— 用户看到的就是「一直不恢复」。
  //
  //   2. 一个服务的所有主机必须落在同一个组里。视频站的播放清单来自一个
  //      域名、视频分片来自另一个；两个域名走了不同出口，分片就会被判 403
  //      （googlevideo 的地址按请求方 IP 签名）。表现是「页面能开、
  //      视频一直转圈」，而且时好时坏。
  {
    const proton2 = {
      privateKey: "PKP", expiresAt: Math.floor(Date.now() / 1000) + 604800,
      servers: [{ name: "日本1", cc: "JP", ip: "1.1.1.1", port: 51820, pub: "A" }],
    };
    const wind2 = {
      username: "WU", password: "WP",
      servers: [{ tag: "香港1", loc: "香港", host: "hk-016.totallyacdn.com", port: 443 }],
    };
    const zt2 = { ...warp, zeroTrust: true, deviceId: "zt-probe" };
    const y = buildConfig(warp, opera, proton2, wind2, zt2).yaml;
    const grpDef = (name) => {
      const i = y.indexOf(`  - name: ${name}\n`);
      return i < 0 ? "" : y.slice(i, y.indexOf("\n  - name:", i + 10));
    };

    // (1) 测试地址全部 HTTPS。上游在 URLTest 里自己 warn 过：HTTP 测试
    //     地址可能被劫持，而且不兼容 unified-delay 的「重复 HEAD」计时。
    const urls = [...y.matchAll(/^    url: (\S+)$/gm)].map((m) => m[1]);
    t(`测试地址 ${urls.length} 个且全部 HTTPS`,
      urls.length >= 10 && urls.every((u) => u.startsWith("https://")));

    // (2) 严格档：出口本身就是卖点的组，必须带 expected-status。
    //     GroupCommonOption.ExpectedStatus 的 Go 类型是 string，所以值必须
    //     **带引号** —— 不去赌解码器能把整数 204 弱转成字符串，
    //     赌输的代价是整份配置加载不了。
    for (const n of ["🎬 流媒体自动", "Proton-自动", "WS-自动"]) {
      const b = grpDef(n);
      t(`${n} 用严格探测点 + expected-status "204"`,
        b.includes("url: https://www.google.com/generate_204") &&
        b.includes('expected-status: "204"'));
    }
    // 宽松档不能被误加严格判定：误判会让整组掉到成员列表的第一个上，
    // 那比「慢」严重得多。
    for (const n of ["♻️ 自动选择", "WARP直连", "ZT团队边缘"]) {
      const b = grpDef(n);
      t(`${n} 保持宽松探测（不写 expected-status）`,
        b.length > 0 && !b.includes("expected-status"));
    }

    // (3) 流媒体族要「粘」；对照组是网页族，快切没有副作用。
    const st = grpDef("🎬 流媒体自动");
    const au = grpDef("♻️ 自动选择");
    t("🎬 流媒体自动 粘性 interval 300", /interval: 300/.test(st));
    t("🎬 流媒体自动 粘性 tolerance 150（值越大越不愿意换）",
      /tolerance: 150/.test(st));
    t("♻️ 自动选择 仍是快切 90/15（短连接，无副作用）",
      /interval: 90/.test(au) && /tolerance: 15/.test(au));

    // (4) 服务族同出口。直接在 rules 列表上做匹配，不看注释文字 ——
    //     这几个域名全部由内联规则命中，且内联规则排在 RULE-SET 前面。
    const rules = [...y.matchAll(/^  - (DOMAIN[^,]*,[^\n]+)$/gm)].map((m) => m[1]);
    const routeOf = (domain) => {
      const d = domain.toLowerCase();
      for (const line of rules) {
        const [typ, val, target] = line.split(",");
        const v = String(val).toLowerCase();
        if (typ === "DOMAIN-SUFFIX" && (d === v || d.endsWith("." + v))) return target;
        if (typ === "DOMAIN" && d === v) return target;
      }
      return "(未命中)";
    };

    const ytHosts = ["www.youtube.com", "m.youtube.com", "youtu.be", "yt.be",
                     "youtubei.googleapis.com", "www.youtube-nocookie.com",
                     "rr3---sn-abc.googlevideo.com", "i.ytimg.com", "yt3.ggpht.com"];
    const ytTargets = [...new Set(ytHosts.map(routeOf))];
    t(`YouTube 全套 ${ytHosts.length} 个主机命中同一个组 ${ytTargets.join("/")}`,
      ytTargets.length === 1 && ytTargets[0] === "🎬 流媒体");
    // 回归：ggpht.com 曾在 PLAY_DOMAINS 里，规则发得更早，
    // 于是把 yt3.ggpht.com 从 YouTube 族里拆了出去。
    t("yt3.ggpht.com 不再漂到 🌐 落地出口", routeOf("yt3.ggpht.com") !== "🌐 落地出口");

    for (const [label, hosts] of [
      ["Netflix", ["www.netflix.com", "occ-1.nflxvideo.net", "ipv4-c1.nflximg.net", "assets.nflxext.com"]],
      ["Disney+", ["www.disneyplus.com", "x.dssott.com", "bamgrid.com", "cdn.disneystreaming.com"]],
      ["Prime", ["www.primevideo.com", "d1.aiv-cdn.net", "amazonvideo.com"]],
      ["Spotify", ["open.spotify.com", "i.scdn.co", "audio.spotifycdn.com", "cdn.spotifycdn.net"]],
      ["TikTok", ["www.tiktok.com", "api.tiktokv.com", "v16.tiktokcdn.com", "byteoversea.com"]],
    ]) {
      const ts = [...new Set(hosts.map(routeOf))];
      t(`${label} 整族同出口 ${ts.join("/")}`,
        ts.length === 1 && ts[0] !== "(未命中)");
    }

    // (5) 流媒体主机显式钉境外 DNS。原来只靠 geosite:geolocation-!cn，
    //     那条策略依赖地理库；地理库没下载成功时**静默失效**，
    //     直接回落国内 DoH —— 又是一类「先能用、过几天不能用」。
    for (const d of ["youtube.com", "googlevideo.com", "youtubei.googleapis.com",
                     "youtube-nocookie.com", "netflix.com", "spotifycdn.com",
                     "disneyplus.com", "tiktokcdn.com"]) {
      t(`DNS 显式钉境外 +.${d}`, y.includes(`'+.${d}':`));
    }

    // (6) 自动降级链。前面 (1)-(3) 解决的是「探测得准不准」，
    //     这一条解决的是「探准了也逃不出去」：
    //     🎬 流媒体自动 的池子全是 CF 共享出口。整族一起被目标站拉黑时，
    //     严格探测会把它们全标死，而 url-test 全员不合格时退回
    //     proxies[0]（urltest.go 的 fast()）—— 那还是个 CF 出口，原地不动。
    //     兜底链用 fallback 按顺序取第一个活的，于是能一路降到
    //     🌐 落地出口，整批换掉出口 IP。
    const fb = grpDef("🛟 流媒体兜底");
    t("🛟 流媒体兜底 存在且是 fallback",
      /type: fallback/.test(fb));
    t("兜底链第一层是流媒体自动组（CF 三族，最快）",
      fb.includes("      - 🎬 流媒体自动"));
    t("兜底链第二层换到别的出口族（🌐 落地出口）",
      fb.includes("      - 🌐 落地出口"));
    t("兜底链用严格探测 + expected-status",
      fb.includes("url: https://www.google.com/generate_204") &&
      fb.includes('expected-status: "204"'));
    t("兜底链内含 DIRECT 作最后手段", /^      - DIRECT$/m.test(fb));
    // 手机端兼容性：整条默认链上都不能出现 load-balance
    t("兜底链不含 load-balance 组（手机端内核支持不全）",
      !fb.includes("⚡ 聚合"));
    const sm = grpDef("🎬 流媒体");
    t("🎬 流媒体 的首个成员就是兜底链（= 默认走它）",
      /^    proxies:\n      - 🛟 流媒体兜底$/m.test(sm));
    t("手选通道还在（流媒体组仍留着逐个节点）",
      sm.includes("      - 🌐 落地出口") && sm.includes('      - "'));
  }

// ---- 🇺🇸 美国落地 + 4K 流畅 ----
// 起因：ChatGPT/Gemini/NotebookLM/Netflix/TikTok 按出口国家判定，
// 旧版默认落地是延迟最低的亚洲出口，等于默认判错地区；
// 同时 1140 个组合节点 + 高频测速在抢手机 CPU 和带宽，4K 必卡。
{
  const operaUS = { username: "U", password: "P", landings: [
    { tag: "亚洲1", loc: "亚洲", ip: "1.1.1.1", port: 443, host: "as0.sec-tunnel.com" },
    { tag: "美洲1", loc: "美洲", ip: "2.2.2.2", port: 443, host: "am0.sec-tunnel.com" },
    { tag: "美洲2", loc: "美洲", ip: "2.2.2.3", port: 443, host: "am1.sec-tunnel.com" },
  ]};
  const protonUS = { privateKey: "PK", servers: [
    { name: "美国1", cc: "US", ip: "3.3.3.1", port: 51820, pub: "A" },
    { name: "日本1", cc: "JP", ip: "3.3.3.2", port: 51820, pub: "B" },
  ]};
  const windUS = { username: "wu", password: "wp", servers: [
    { tag: "美国西部1", loc: "美国西部", host: "us-w.example.com", port: 443 },
    { tag: "香港1", loc: "香港", host: "hk.example.com", port: 443 },
  ]};
  const r = buildConfig(warp, operaUS, protonUS, windUS);
  const y = r.yaml;
  const grp = (n) => y.split(`  - name: ${n}\n`)[1]?.split("\n  - name:")[0] || "";
  const us = grp("🇺🇸 美国落地");
  t("有 🇺🇸 美国落地 组且是 fallback（粘住出口不中途换 IP）",
    /type: fallback/.test(us));
  t("美国落地顺序 Opera美洲 -> Proton-美国 -> WS-美国西部",
    us.indexOf("- 美洲线路") >= 0 &&
    us.indexOf("- 美洲线路") < us.indexOf("- Proton-美国") &&
    us.indexOf("- Proton-美国") < us.indexOf("- WS-美国西部"));
  t("美国落地不含亚洲/香港出口",
    !us.includes("亚洲线路") && !us.includes("WS-香港"));
  t("美国落地用严格探测", us.includes('expected-status: "204"'));
  for (const d of ["netflix.com", "nflxvideo.net", "tiktok.com",
                   "tiktokv.com", "ibytedtos.com"]) {
    t(`${d} 走美国落地`, y.includes(`DOMAIN-SUFFIX,${d},🇺🇸 美国落地`));
  }
  t("YouTube 不绕美国（亚洲出口更快，4K 更稳）",
    y.includes("DOMAIN-SUFFIX,googlevideo.com,🎬 流媒体"));
  t("🌐 落地出口首选美国落地",
    /^    proxies:\n      - 🇺🇸 美国落地$/m.test(grp("🌐 落地出口")));
  t("组合瘦身到每落地 10 个首跳", r.combos === 30);
  t("规则集经代理下载（raw.githubusercontent 国内直连拉不到）",
    (y.match(/proxy: 🚀 节点选择/g) || []).length >= 20);
  // 4K：单族聚合 round-robin，同出口 IP 摊多隧道
  t("⚡ 聚合WARP 是 round-robin（4K 多连接摊隧道）",
    /strategy: round-robin/.test(grp("⚡ 聚合WARP")));
  t("⚡ 聚合（混族）保持 consistent-hashing",
    /strategy: consistent-hashing/.test(grp("⚡ 聚合")));
  const stream = grp("🎬 流媒体");
  t("🎬 流媒体手选里聚合WARP 排在混族聚合前",
    stream.indexOf("- ⚡ 聚合WARP") >= 0 &&
    stream.indexOf("- ⚡ 聚合WARP") < stream.indexOf("- ⚡ 聚合\n"));
}

console.log(`\n通过 ${pass} 失败 ${fail}`);
if (fail) process.exit(1);
