import com.sun.source.tree.*;
import com.sun.source.util.*;
import java.nio.file.*;
import java.util.*;
import javax.tools.*;

class Design {
    static final Path BASE = Path.of("src/main/java/com/example/employee_system/presentation");
    static final StringBuilder doc = new StringBuilder();
    static final Set<String> forms = new TreeSet<>();

    static void line(String text) { doc.append(text).append('\n'); }

    static void row(Object... cells) {
        var r = new StringJoiner(" | ", "| ", " |");
        for (Object c : cells)
            r.add(c.toString().replaceAll("\\s+", " ").replace("&", "&amp;")
                .replace("<", "&lt;").replace("|", "&#124;").replace("_", "\\_"));
        line(r.toString());
    }

    static ClassTree parse(Path file) throws Exception {
        var compiler = ToolProvider.getSystemJavaCompiler();
        var errors = new DiagnosticCollector<JavaFileObject>();
        try (var fm = compiler.getStandardFileManager(errors, Locale.ROOT, java.nio.charset.StandardCharsets.UTF_8)) {
            var task = (JavacTask) compiler.getTask(null, fm, errors, List.of("-proc:none"),
                null, fm.getJavaFileObjects(file));
            var unit = task.parse().iterator().next();
            if (errors.getDiagnostics().stream().anyMatch(d -> d.getKind() == Diagnostic.Kind.ERROR))
                throw new IllegalArgumentException(errors.getDiagnostics().toString());
            return unit.getTypeDecls().stream().filter(t -> t instanceof ClassTree)
                .map(ClassTree.class::cast).filter(t -> file.endsWith(t.getSimpleName() + ".java"))
                .findFirst().orElseThrow();
        }
    }

    static void describe(MethodTree method, AnnotationTree mapping) {
        line("\n## " + method.getName() + "\n");
        line("| 項目 | 実装からの抽出結果 |\n|---|---|");
        row("HTTP マッピング", mapping);
        for (var p : method.getParameters()) {
            var type = p.getType().toString();
            if (type.endsWith("Request") && Files.isRegularFile(BASE.resolve("request/" + type + ".java")))
                forms.add(type);
            row("引数", p);
        }
        new TreeScanner<Void, Void>() {
            public Void visitMethodInvocation(MethodInvocationTree call, Void unused) {
                String name = call.getMethodSelect().toString();
                var args = call.getArguments();
                if (name.contains("Service.")) row("サービス呼出し", name);
                if (!args.isEmpty() && name.endsWith(".addAttribute")) row("モデル属性", args.getFirst());
                if (!args.isEmpty() && name.endsWith(".rejectValue")) row("エラー対象", args.getFirst());
                return super.visitMethodInvocation(call, unused);
            }
            public Void visitReturn(ReturnTree ret, Void unused) {
                if (ret.getExpression() instanceof LiteralTree literal &&
                    literal.getValue() instanceof String view && !view.startsWith("redirect:")) {
                    var path = Path.of("src/main/resources/templates", view + ".html");
                    row("表示先", Files.isRegularFile(path) ? path.toString().replace('\\', '/') : "要確認 " + view);
                } else row("戻り値", ret.getExpression());
                return null;
            }
        }.scan(method.getBody(), null);
        line("\n- 処理条件・権限・データ範囲　要確認\n- 正常時の処理と遷移　要確認\n- 例外・入力エラー時の処理　要確認");
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 4 && args[0].equals("--new")) {
            String title = args[1].strip();
            String requirements = Files.readString(Path.of(args[2])).replaceFirst("^\uFEFF", "").strip();
            if (title.isBlank() || title.lines().count() != 1 || requirements.isBlank() ||
                    !args[3].endsWith(".md"))
                throw new IllegalArgumentException("機能名、空でない要件、出力先 .md を指定してください");
            String template = Files.readString(Path.of("tools/design-template.md"));
            String draft = template.replace("{{name}}", title).replace("{{requirements}}",
                    requirements.lines().map(s -> "> " + s).collect(java.util.stream.Collectors.joining("\n")));
            Path output = Path.of(args[3]).toAbsolutePath();
            Files.createDirectories(output.getParent());
            Files.writeString(output, draft, StandardOpenOption.CREATE_NEW);
            System.out.println(output);
            return;
        }
        if (args.length != 2 || !args[0].matches("\\w+Controller(#\\w+)?") || !args[1].endsWith(".md"))
            throw new IllegalArgumentException("java tools/Design.java --new 機能名 requirements.md output.md\n"
                + "java tools/Design.java \"EmployeeController#employees\" output.md");
        var target = args[0].split("#");
        var file = BASE.resolve("controller/" + target[0] + ".java");
        var controller = parse(file);
        if (controller.getModifiers().getAnnotations().stream()
                .anyMatch(a -> a.getAnnotationType().toString().endsWith("Mapping")))
            throw new IllegalArgumentException("クラス単位のマッピングには未対応です");
        line("# 詳細設計書（下書き） " + args[0] + "\n");
        line("参照元 `" + file.toString().replace('\\','/') + "`\n");
        line("目的・利用者・前提条件　要確認\n");
        line("> メソッド上の HTTP マッピングと直接参照を静的に抽出。各行は分岐を含む候補であり、実行順や検証の実施を保証しません。");
        int count = 0;
        for (var member : controller.getMembers()) {
            if (!(member instanceof MethodTree m) ||
                    target.length == 2 && !m.getName().contentEquals(target[1])) continue;
            for (var a : m.getModifiers().getAnnotations()) {
                if (!a.getAnnotationType().toString().endsWith("Mapping")) continue;
                describe(m, a);
                count++;
            }
        }
        if (count == 0) throw new IllegalArgumentException("対象の HTTP 処理がありません");
        for (String form : forms) {
            var source = BASE.resolve("request/" + form + ".java");
            line("\n## 入力定義 " + form + "\n");
            line("| 項目 | Java 型 | 宣言された注釈 |\n|---|---|---|");
            for (var member : parse(source).getMembers())
                if (member instanceof VariableTree field &&
                    !field.getModifiers().getFlags().contains(javax.lang.model.element.Modifier.STATIC))
                    row(field.getName(), field.getType(), String.join(" / ",
                        field.getModifiers().getAnnotations().stream().map(Object::toString).toList()));
        }
        line("\n## データアクセス\n\n| 処理 | Mapper ID | テーブル・操作 | 条件・トランザクション |\n|---|---|---|---|\n| 要確認 | | | |");
        line("\n## テスト観点\n\n| ケース | 前提・操作 | 期待結果 |\n|---|---|---|\n| 正常 | 要確認 | |\n| 入力不備 | 要確認 | |\n| 権限外 | 要確認 | |");
        line("\n## 未決事項\n\n要確認");
        Path output = Path.of(args[1]).toAbsolutePath();
        Files.createDirectories(output.getParent());
        Files.writeString(output, doc, StandardOpenOption.CREATE_NEW);
        System.out.println(output);
    }
}
