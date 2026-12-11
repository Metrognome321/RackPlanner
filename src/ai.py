"""AI helpers for RackPlanner: fill in a device from its model name, and read a rack from a photo.

The API key lives on the server (data/ai.json, or the ANTHROPIC_API_KEY / OPENAI_API_KEY environment
variables), never in the page. Claude goes through the official anthropic SDK, ChatGPT through the openai SDK.
Both answer in a fixed JSON shape; the page cleans what comes back the same way it cleans a saved plan.
"""
import base64
import json
import os
import re

PROVIDERS = {
    "claude": {"name": "Claude (Anthropic)", "model": "claude-opus-5-5", "env": "ANTHROPIC_API_KEY"},
    "openai": {"name": "ChatGPT (OpenAI)", "model": "gpt-5", "env": "OPENAI_API_KEY"},
}
# Claude models that take the server-side refusal fallback (opt-in, re-runs a declined request on another model)
FALLBACK_MODELS = {"claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"}


class AIError(Exception):
    def __init__(self, msg, status=502):
        super().__init__(msg)
        self.status = status


# ---- settings -------------------------------------------------------------------------------------------

def load(path):
    try:
        cfg = json.loads(path.read_text("utf-8"))
        return cfg if isinstance(cfg, dict) else {}
    except (OSError, ValueError):
        return {}


def active(cfg):
    """(provider, key, model, where) for the key in use, or None. A saved key wins over the environment."""
    prov = cfg.get("provider") if cfg.get("provider") in PROVIDERS else None
    if prov and cfg.get("key"):
        return prov, cfg["key"], cfg.get("model") or PROVIDERS[prov]["model"], "saved"
    for p in ([prov] if prov else []) + [p for p in PROVIDERS if p != prov]:
        k = os.environ.get(PROVIDERS[p]["env"], "").strip()
        if k:
            return p, k, (cfg.get("model") if cfg.get("provider") == p else None) or PROVIDERS[p]["model"], "env"
    return None


def public(cfg):
    """What the page may see: never the key, only its last 4 characters."""
    a = active(cfg)
    out = {"on": bool(a), "providers": {k: {"name": v["name"], "model": v["model"]} for k, v in PROVIDERS.items()}}
    if a:
        out.update(provider=a[0], model=a[2], where=a[3], hint="…" + a[1][-4:])
    return out


def update(path, body, cfg):
    """Save the provider, model and (if given) key. An empty key with clear=true removes the saved key."""
    if body.get("clear"):
        cfg = {}
    else:
        prov = body.get("provider")
        if prov not in PROVIDERS:
            raise AIError("Pick Claude or ChatGPT", 400)
        key = str(body.get("key") or "").strip()
        model = re.sub(r"[^A-Za-z0-9._:\-/]", "", str(body.get("model") or ""))[:60]
        if key and (len(key) < 20 or len(key) > 300 or re.search(r"\s", key)):
            raise AIError("That doesn't look like an API key", 400)
        if not key and cfg.get("provider") == prov:
            key = cfg.get("key", "")
        cfg = {"provider": prov, "model": model or PROVIDERS[prov]["model"]}
        if key:
            cfg["key"] = key
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg), "utf-8")
    os.replace(tmp, path)
    return cfg


# ---- answer shapes --------------------------------------------------------------------------------------

PTYPES = ["rj", "sfp", "usb", "con", "mini"]
PLACES = ["fr", "fl", "rr", "rl"]
LOOKS = ["net", "server", "ups", "pdu", "patch24", "patch48", "patch12", "fibre", "mgr", "shelf", "blank"]
INLETS = ["c14", "c16", "c20", "c8", "c6", "dc", "usbc", "poe", "dcin", "uk", "c14p", "c20p", "us", "hw", "none"]
KINDS = ["switch", "router", "firewall", "gateway", "patch", "fibre", "cable-manager", "brush", "blank", "vent",
         "shelf", "server", "nas", "ups", "pdu", "other"]
SURE = ["high", "medium", "low"]


def _obj(props):
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


GROUP = _obj({
    "n": {"type": "string", "description": "Short group name, at most 12 characters: LAN, WAN, SFP+, PoE, MGMT, Console. Empty for plain ports."},
    "c": {"type": "integer", "description": "How many ports in this group."},
    "t": {"type": "string", "enum": PTYPES, "description": "rj = RJ45 copper, sfp = any SFP/SFP+/SFP28/QSFP cage, usb = USB-A, con = RJ45 console, mini = mini-USB console."},
    "at": {"type": "string", "enum": PLACES, "description": "Where the group sits: fr front right, fl front left, rr rear right, rl rear left (sides as seen looking at that face)."},
})

DEVICE = _obj({
    "name": {"type": "string", "description": "Maker and model, at most 40 characters, e.g. 'Cisco Catalyst C9300-48P'."},
    "sku": {"type": "string", "description": "Exact part number if known, else empty."},
    "look": {"type": "string", "enum": LOOKS, "description": "net = any switch, router, firewall or gateway (ports set by groups); server = server, NAS, NVR or appliance; patch24/patch48/patch12 = copper patch panels; fibre = fibre panel; mgr = cable manager; blank = blanking or plain front."},
    "h": {"type": "integer", "description": "Height in rack units (1-10)."},
    "w": {"type": "integer", "enum": [19, 10], "description": "Rack width it mounts in, inches."},
    "dep": {"type": "integer", "description": "Depth front to back in mm, 0 if unknown."},
    "watts": {"type": "number", "description": "Typical maximum power draw in watts including PoE, 0 if unknown."},
    "groups": {"type": "array", "items": GROUP, "description": "Port groups, in the order the ports are numbered. Only for look 'net'; empty otherwise. At most 8 groups, 96 ports in all."},
    "pw": {"type": "string", "enum": INLETS, "description": "Mains inlet: c14 IEC C14 (most kit), c20, c8 figure-8, dc external adapter, usbc, poe, uk fixed UK plug lead, none."},
    "pwn": {"type": "integer", "description": "Number of power supplies (1-4)."},
    "note": {"type": "string", "description": "One or two short sentences: anything assumed or worth checking. Plain words."},
    "sure": {"type": "string", "enum": SURE, "description": "How sure you are this matches the real model."},
})

RACK = _obj({
    "rack": _obj({
        "size": {"type": "integer", "description": "Total height of the rack in U, 0 if it can't be told."},
        "std": {"type": "integer", "enum": [19, 10], "description": "19-inch or 10-inch rack."},
        "name": {"type": "string", "description": "A short name for the rack, e.g. 'Comms rack' or what a label says."},
    }),
    "units": {"type": "array", "description": "Every rack-mounted item, from the top of the rack down.", "items": _obj({
        "u": {"type": "integer", "description": "The lowest U the item occupies, counting 1 at the bottom of the rack. Use the rail numbers if they show; otherwise count from the bottom."},
        "h": {"type": "integer", "description": "Height in U."},
        "kind": {"type": "string", "enum": KINDS},
        "label": {"type": "string", "description": "Text written on a label on the unit, else empty."},
        "model": {"type": "string", "description": "Maker and model if the logo or model text can be read or recognised, else a plain description like '24-port patch panel'."},
        "sku": {"type": "string", "description": "Part number if readable, else empty."},
        "ports": {"type": "integer", "description": "For patch and fibre panels: number of ports. Otherwise 0."},
        "groups": {"type": "array", "items": GROUP, "description": "For switches, routers, firewalls and gateways: the front port groups you can see, in port-number order. Empty otherwise."},
        "dep": {"type": "integer", "description": "Depth in mm if the model is known, else 0."},
        "sure": {"type": "string", "enum": SURE},
    })},
    "note": {"type": "string", "description": "One or two short sentences on what couldn't be read or was guessed."},
})

DEVICE_SYS = """You fill in network and comms-rack equipment for RackPlanner, a rack-planning tool.
Given a model name or part number, return the real device's details: height in U, depth, power inlet, number of power supplies, and every port, grouped the way the device's own port numbering runs (for example 48 RJ45 then 4 SFP+). Put console, management and USB ports in their own groups, on the face where they really are.
Use 'net' for any switch, router, firewall, gateway or other device with network ports. Look up the datasheet if you can.
If you don't know the model, give your best estimate for a device of that kind, set sure to low, and say so in the note. Use British English."""

RACK_SYS = """You read photos of comms racks for RackPlanner, a rack-planning tool, and list what is mounted so the team can edit it afterwards.
List every rack-mounted item from the top down: switches, patch panels, cable managers, brush and blanking panels, shelves, servers, UPSs, PDUs. Skip loose cables and kit sitting on top of the rack.
Work out each item's U position and height. Use the numbers on the rails when they show; otherwise count units from the bottom (one U is 44.45 mm, about the height of a 1U switch). Gaps are empty U: leave them out.
For switches and other network kit, read the maker and model from the badge if you can, and count the front ports in groups (copper RJ45, SFP cages, console). For patch panels give the port count.
Use British English. Be honest in 'sure' and the note about anything you couldn't see clearly."""


# ---- calls ----------------------------------------------------------------------------------------------

def _parse(text):
    text = (text or "").strip()
    try:
        return json.loads(text)
    except ValueError:
        a, b = text.find("{"), text.rfind("}")
        if a >= 0 and b > a:
            try:
                return json.loads(text[a:b + 1])
            except ValueError:
                pass
    raise AIError("The AI's answer couldn't be read. Try again.")


def _claude(key, model, system, content, schema, effort, web):
    import anthropic
    client = anthropic.Anthropic(api_key=key, timeout=300, max_retries=2)
    messages = [{"role": "user", "content": content}]
    use_format = True
    for _ in range(4):
        kw = dict(model=model, max_tokens=32000, system=system, messages=messages,
                  thinking={"type": "adaptive"}, output_config={"effort": effort})
        if use_format:
            kw["output_config"]["format"] = {"type": "json_schema", "schema": schema}
        else:
            system_extra = "\n\nReply with only a JSON object matching this schema, no other text:\n" + json.dumps(schema)
            kw["system"] = system + system_extra
        if web:
            kw["tools"] = [{"type": "web_search_20260318", "name": "web_search", "max_uses": 4}]
        if model in FALLBACK_MODELS:
            kw["betas"] = ["server-side-fallback-2026-07-01"]
            kw["fallbacks"] = "default"
        try:
            with client.beta.messages.stream(**kw) as s:
                msg = s.get_final_message()
        except anthropic.BadRequestError as e:
            # web search results carry citations, which some setups won't mix with a fixed answer shape
            if use_format and web and re.search(r"citation|format|schema", str(e.message), re.I):
                use_format = False
                continue
            raise AIError(f"Claude turned the request down: {e.message}", 400)
        except anthropic.AuthenticationError:
            raise AIError("Claude didn't accept the API key. Check it in the AI settings.", 401)
        except anthropic.PermissionDeniedError:
            raise AIError("That API key isn't allowed to use this model.", 403)
        except anthropic.NotFoundError:
            raise AIError(f"Claude doesn't know the model '{model}'. Check it in the AI settings.", 400)
        except anthropic.RateLimitError:
            raise AIError("Claude is busy or the account's limit is used up. Try again in a minute.", 429)
        except anthropic.APIStatusError as e:
            raise AIError(f"Claude had a problem ({e.status_code}). Try again shortly.")
        except anthropic.APIConnectionError:
            raise AIError("Couldn't reach Claude. Check this PC's internet connection.")
        if msg.stop_reason == "pause_turn":  # a long web search: hand the turn back to carry on
            messages = [messages[0], {"role": "assistant", "content": msg.content}]
            continue
        if msg.stop_reason == "refusal":
            raise AIError("Claude declined to answer that one.", 422)
        if msg.stop_reason == "max_tokens":
            raise AIError("The answer was too long. Try a smaller photo or one rack at a time.")
        texts = [b.text for b in msg.content if b.type == "text"]
        if not texts:
            raise AIError("Claude didn't give an answer. Try again.")
        try:
            return _parse(texts[-1])
        except AIError:
            return _parse("".join(texts))
    raise AIError("Claude took too long. Try again.")


def _openai(key, model, system, text, image, schema, name, web):
    import openai
    client = openai.OpenAI(api_key=key, timeout=300, max_retries=2)
    content = [{"type": "input_text", "text": text}]
    if image:
        content.append({"type": "input_image", "image_url": image})
    kw = dict(model=model, instructions=system, input=[{"role": "user", "content": content}],
              text={"format": {"type": "json_schema", "name": name, "schema": schema, "strict": True}})
    if web:
        kw["tools"] = [{"type": "web_search"}]
    try:
        r = client.responses.create(**kw)
    except openai.AuthenticationError:
        raise AIError("OpenAI didn't accept the API key. Check it in the AI settings.", 401)
    except openai.PermissionDeniedError:
        raise AIError("That API key isn't allowed to use this model.", 403)
    except openai.NotFoundError:
        raise AIError(f"OpenAI doesn't know the model '{model}'. Check it in the AI settings.", 400)
    except openai.RateLimitError:
        raise AIError("OpenAI is busy or the account's limit is used up. Try again in a minute.", 429)
    except openai.BadRequestError as e:
        raise AIError(f"OpenAI turned the request down: {e.message}", 400)
    except openai.APIStatusError as e:
        raise AIError(f"OpenAI had a problem ({e.status_code}). Try again shortly.")
    except openai.APIConnectionError:
        raise AIError("Couldn't reach OpenAI. Check this PC's internet connection.")
    return _parse(r.output_text)


def _need(cfg):
    a = active(cfg)
    if not a:
        raise AIError("No AI key is set up yet. Add one under Rack → AI assistant.", 400)
    return a


def device(cfg, query):
    q = re.sub(r"\s+", " ", str(query or "")).strip()[:200]
    if len(q) < 2:
        raise AIError("Type a model name or part number first", 400)
    prov, key, model, _ = _need(cfg)
    user = f"Device: {q}"
    if prov == "claude":
        return _claude(key, model, DEVICE_SYS, user, DEVICE, "medium", True)
    return _openai(key, model, DEVICE_SYS, user, None, DEVICE, "device", True)


IMG = re.compile(r"^data:(image/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$")


def rack(cfg, image, hint):
    m = IMG.match(str(image or ""))
    if not m:
        raise AIError("Send a JPEG, PNG or WebP photo", 400)
    try:
        if len(base64.b64decode(m.group(2), validate=True)) > 5 * 1024 * 1024:
            raise AIError("That photo is too big (5 MB at most)", 400)
    except ValueError:
        raise AIError("That photo couldn't be read", 400)
    prov, key, model, _ = _need(cfg)
    h = re.sub(r"\s+", " ", str(hint or "")).strip()[:300]
    user = "List the rack-mounted equipment in this photo." + (f" Notes from the user: {h}" if h else "")
    if prov == "claude":
        content = [{"type": "image", "source": {"type": "base64", "media_type": m.group(1), "data": m.group(2)}},
                   {"type": "text", "text": user}]
        return _claude(key, model, RACK_SYS, content, RACK, "high", False)
    return _openai(key, model, RACK_SYS, user, image, RACK, "rack", False)
