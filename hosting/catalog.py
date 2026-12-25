"""Prepare a small private metadata fallback from an existing public Meny RSS file."""
from pathlib import Path
import sys
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

source = Path(sys.argv[1])
if source.stat().st_size > 5_000_000:
    raise ValueError("Feed too large")
channel = ET.parse(source).find("channel")
if channel.findtext("link") != "https://www.sverigesradio.se/poddar/meny":
    raise ValueError("Expected the Meny podcast feed")
root = ET.Element("rss")
out = ET.SubElement(root, "channel")
for item in channel.findall("item"):
    media = item.find("enclosure")
    if media is None:
        continue
    url = urlsplit(media.get("url", ""))
    if (url.scheme != "https" or url.netloc != "static-cdn.sr.se"
            or not url.path.startswith("/laddahem/podradio/") or url.query):
        continue
    entry = ET.SubElement(out, "item")
    for name in ("title", "pubDate", "link"):
        ET.SubElement(entry, name).text = item.findtext(name)
    ET.SubElement(entry, "enclosure", url=url.geturl(), type="audio/mpeg")
    if len(out) == 50:
        break
if not len(out):
    raise ValueError("No suitable metadata in feed")
Path("dist").mkdir(exist_ok=True)
ET.ElementTree(root).write("dist/meny.xml",encoding="utf-8")
