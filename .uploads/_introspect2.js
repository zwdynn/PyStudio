var out = [];
function tryit(name, fn) {
    try { fn(); } catch (e) { out.push("ERR " + name + ": " + e); }
}
function dumpMethods(name) {
    try {
        var c = Java.type(name);
        out.push("=== methods " + name);
        var ms = c.class.getMethods();
        for (var i = 0; i < ms.length; i++) out.push("  " + ms[i].toString());
    } catch (e) { out.push("ERR " + name + ": " + e); }
}
function dumpFields(name) {
    try {
        var c = Java.type(name);
        out.push("=== fields " + name);
        var fs = c.class.getFields();
        for (var i = 0; i < fs.length; i++) {
            var v;
            try { v = fs[i].get(null); } catch (e) { v = "<nonnull>"; }
            out.push("  " + fs[i].toString() + " = " + v);
        }
    } catch (e) { out.push("ERR " + name + ": " + e); }
}
dumpMethods('com.cburch.logisim.data.AttributeSet');
dumpMethods('com.cburch.logisim.circuit.SplitterFactory');
dumpFields('com.cburch.logisim.circuit.Splitter');
dumpMethods('com.cburch.logisim.comp.EndData');
dumpMethods('com.cburch.logisim.comp.Component');
print(out.join("\n"));
