var out = [];
try {
    var BO = Java.type('com.cburch.logisim.circuit.SplitterAttributes$BitOutOption');
    out.push("=== BitOutOption fields");
    var fs = BO.class.getDeclaredFields();
    for (var i = 0; i < fs.length; i++) {
        var f = fs[i]; try { f.setAccessible(true); } catch (e) { }
        var v = null; try { v = f.get(null); } catch (e) { v = "<" + e + ">"; }
        out.push("  " + f.toString() + " = " + v);
    }
    var cs = BO.class.getDeclaredConstructors();
    out.push("=== constructors");
    for (var i = 0; i < cs.length; i++) out.push("  " + cs[i].toString());
} catch (e) { out.push("ERR " + e); }
// try setting bit to "none" via the attribute's parse
var SF = Java.type('com.cburch.logisim.circuit.SplitterFactory');
var f = SF.instance;
var a = f.createAttributeSet();
var Direction = Java.type('com.cburch.logisim.data.Direction');
var Integer = Java.type('java.lang.Integer');
function bw(n) { return Java.type('com.cburch.logisim.data.BitWidth').create(n); }
function loc(x, y) { return Java.type('com.cburch.logisim.data.Location').create(x, y); }
a.setValue(a.getAttribute('incoming'), bw(16));
a.setValue(a.getAttribute('fanout'), Integer.valueOf(2));
a.setValue(a.getAttribute('facing'), Direction.EAST);
var at0 = a.getAttribute('bit0');
out.push("bit0 attr class=" + at0.getClass());
var ms = at0.getClass().getMethods();
for (var i = 0; i < ms.length; i++) { var s = ms[i].toString(); if (s.indexOf('parse') >= 0 || s.indexOf('Values') >= 0) out.push("  " + s); }
try { out.push("parse none -> " + at0.parse('none')); } catch (e) { out.push("parse none ERR " + e); }
try { out.push("parse 1 -> " + at0.parse('1')); } catch (e) { out.push("parse 1 ERR " + e); }
print(out.join("\n"));
