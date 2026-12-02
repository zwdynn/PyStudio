var out = [];
function loc(x, y) { return Java.type('com.cburch.logisim.data.Location').create(x, y); }
function bw(n) { return Java.type('com.cburch.logisim.data.BitWidth').create(n); }
function showEnds(comp) {
    var ends = comp.getEnds();
    var it = ends.iterator(); var i = 0;
    while (it.hasNext()) {
        var e = it.next(); var l = e.getLocation();
        out.push("    end" + i + ": (" + l.getX() + "," + l.getY() + ") width=" + e.getWidth().getWidth() + " in=" + e.isInput() + " out=" + e.isOutput());
        i++;
    }
}
try {
    var SA = Java.type('com.cburch.logisim.circuit.SplitterAttributes');
    out.push("=== SplitterAttributes fields");
    var fs = SA.class.getDeclaredFields();
    for (var i = 0; i < fs.length; i++) {
        var f = fs[i];
        try { f.setAccessible(true); } catch (e) { }
        var v = null; try { v = f.get(null); } catch (e) { v = "<" + e + ">"; }
        out.push("  " + f.toString() + " = " + v);
    }
} catch (e) { out.push("ERR SA " + e); }
var SF = Java.type('com.cburch.logisim.circuit.SplitterFactory');
var f = SF.instance;
var a = f.createAttributeSet();
var Direction = Java.type('com.cburch.logisim.data.Direction');
var Integer = Java.type('java.lang.Integer');
a.setValue(a.getAttribute('incoming'), bw(16));
a.setValue(a.getAttribute('fanout'), Integer.valueOf(2));
a.setValue(a.getAttribute('facing'), Direction.EAST);
for (var i = 0; i < 16; i++) {
    var at = a.getAttribute('bit' + i);
    if (at) a.setValue(at, Integer.valueOf(i < 7 || i === 15 ? 0 : 1));
}
// bit7 and bit15 should be 'none'
out.push("=== Splitter bits set (7->0, 8-14->1, 15->0) attempt");
var c = f.createComponent(loc(0, 0), a);
out.push("  bounds=" + c.getBounds());
showEnds(c);
try {
    var Constant = Java.type('com.cburch.logisim.std.wiring.Constant');
    var cf = new Constant();
    var ca = cf.createAttributeSet();
    ca.setValue(ca.getAttribute('width'), bw(7));
    out.push("=== Constant width7 bounds=" + cf.createComponent(loc(0, 0), ca).getBounds());
    showEnds(cf.createComponent(loc(0, 0), ca));
} catch (e) { out.push("ERR Constant " + e); }
try {
    var Adder = Java.type('com.cburch.logisim.std.arith.Adder');
    var af = new Adder();
    var aa = af.createAttributeSet();
    aa.setValue(aa.getAttribute('width'), bw(7));
    out.push("=== Adder width7");
    showEnds(af.createComponent(loc(0, 0), aa));
} catch (e) { out.push("ERR Adder7 " + e); }
print(out.join("\n"));
