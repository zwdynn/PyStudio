var out = [];
function loc(x, y) { return Java.type('com.cburch.logisim.data.Location').create(x, y); }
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
        out.push("=== " + name + " defaults:");
        dumpAttrs(a);
        if (settings) {
            for (var k in settings) {
                var at = a.getAttribute(k);
                if (at == null) { out.push("    (no attribute " + k + ")"); continue; }
                a.setValue(at, settings[k]);
            }
        }
        out.push("  after set:");
        dumpAttrs(a);
        var c = f.createComponent(loc(0, 0), a);
        out.push("  bounds=" + c.getBounds());
        showEnds(c);
    } catch (e) {
        out.push("ERR " + name + ": " + e);
        if (e.javaException) e.javaException.printStackTrace();
    }
}
var Direction = Java.type('com.cburch.logisim.data.Direction');
testFactory('com.cburch.logisim.std.arith.Adder', { width: Java.type('java.lang.Integer').valueOf(8) });
testFactory('com.cburch.logisim.std.arith.Adder', { width: Java.type('java.lang.Integer').valueOf(16) });
testFactory('com.cburch.logisim.std.wiring.Pin', { facing: Direction.EAST, width: Java.type('java.lang.Integer').valueOf(16), output: false });
testFactory('com.cburch.logisim.std.wiring.Tunnel', { facing: Direction.EAST, width: Java.type('java.lang.Integer').valueOf(16) });
testFactory('com.cburch.logisim.circuit.SplitterFactory', { facing: Direction.EAST, fanout: Java.type('java.lang.Integer').valueOf(2), incoming: Java.type('java.lang.Integer').valueOf(16) });
print(out.join("\n"));
