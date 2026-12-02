var out = [];
function loc(x, y) { return Java.type('com.cburch.logisim.data.Location').create(x, y); }
function bw(n) { return Java.type('com.cburch.logisim.data.BitWidth').create(n); }
function showEnds(comp) {
    var ends = comp.getEnds();
    var it = ends.iterator();
    var i = 0;
    while (it.hasNext()) {
        var e = it.next();
        var l = e.getLocation();
        out.push("    end" + i + ": (" + l.getX() + "," + l.getY() + ") width=" + e.getWidth().getWidth() +
            " in=" + e.isInput() + " out=" + e.isOutput());
        i++;
    }
}
var SF = Java.type('com.cburch.logisim.circuit.SplitterFactory');
var f = SF.instance;
var a = f.createAttributeSet();
out.push("=== splitter attrs");
var list = a.getAttributes(); var it = list.iterator();
while (it.hasNext()) {
    var at = it.next();
    var v = a.getValue(at);
    out.push("  attr " + at.getName() + " = " + v + " class=" + (v ? v.getClass() : "null"));
    try {
        var vals = at.getValues ? at.getValues() : null;
        if (vals) { var s = []; for (var k = 0; k < vals.size(); k++) s.push(String(vals.get(k))); out.push("      values=" + s.join(",")); }
    } catch (e) { }
}
print(out.join("\n"));
