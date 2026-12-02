var out = [];
function loc(x, y) { return Java.type('com.cburch.logisim.data.Location').create(x, y); }
function bw(n) { return Java.type('com.cburch.logisim.data.BitWidth').create(n); }
function dumpAttrs(attrs) {
    var list = attrs.getAttributes();
    var it = list.iterator();
    while (it.hasNext()) {
        var at = it.next();
        var v = attrs.getValue(at);
        out.push("    attr " + at.getName() + " = " + v + " [" + (v ? v.getClass() : null) + "]");
    }
}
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
function testFactory(name, settings) {
    try {
        var F = Java.type(name);
        var f = new F();
        var a = f.createAttributeSet();
        out.push("=== " + name);
        if (settings) {
            for (var k in settings) {
                var at = a.getAttribute(k);
                if (at == null) { out.push("    (no attribute " + k + ")"); continue; }
                a.setValue(at, settings[k]);
            }
        }
        out.push("  attrs:");
        dumpAttrs(a);
        var c = f.createComponent(loc(0, 0), a);
        out.push("  bounds=" + c.getBounds());
        showEnds(c);
    } catch (e) {
        out.push("ERR " + name + ": " + e);
    }
}
var Direction = Java.type('com.cburch.logisim.data.Direction');
testFactory('com.cburch.logisim.std.arith.Adder', null);
testFactory('com.cburch.logisim.std.arith.Adder', { width: bw(16) });
testFactory('com.cburch.logisim.std.wiring.Pin', { facing: Direction.EAST, width: bw(16), output: false });
testFactory('com.cburch.logisim.std.wiring.Tunnel', { facing: Direction.EAST, width: bw(16) });
testFactory('com.cburch.logisim.std.wiring.Tunnel', { facing: Direction.NORTH, width: bw(7) });
testFactory('com.cburch.logisim.circuit.SplitterFactory', { facing: Direction.EAST, fanout: 2, incoming: 16 });
try {
    var SF = Java.type('com.cburch.logisim.circuit.SplitterFactory');
    out.push("=== SplitterFactory declared fields");
    var fs = SF.class.getDeclaredFields();
    for (var i = 0; i < fs.length; i++) out.push("  " + fs[i].toString());
    var cs = SF.class.getDeclaredConstructors();
    out.push("=== SplitterFactory constructors");
    for (var i = 0; i < cs.length; i++) out.push("  " + cs[i].toString());
    var ms = SF.class.getDeclaredMethods();
    out.push("=== SplitterFactory declared methods");
    for (var i = 0; i < ms.length; i++) out.push("  " + ms[i].toString());
} catch (e) { out.push("ERR inspect: " + e); }
print(out.join("\n"));
