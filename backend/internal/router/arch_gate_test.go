package router_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/opregistry"
)

func TestArchitectureBoundaries(t *testing.T) {
	internalRoot := filepath.Clean("..")
	fset := token.NewFileSet()

	err := filepath.WalkDir(internalRoot, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}

		rel, err := filepath.Rel(internalRoot, path)
		if err != nil {
			return err
		}
		slashRel := filepath.ToSlash(rel)

		fileAST, err := parser.ParseFile(fset, path, nil, parser.ParseComments)
		if err != nil {
			t.Fatalf("parse %s: %v", slashRel, err)
		}

		// Gate 1: CloudWeGo Eino is ONLY permitted inside module/agent/engine/einoimpl/
		for _, imp := range fileAST.Imports {
			impPath, _ := strconv.Unquote(imp.Path.Value)
			if strings.HasPrefix(impPath, "github.com/cloudwego/eino") &&
				!strings.HasPrefix(slashRel, "module/agent/engine/einoimpl/") {
				t.Errorf("arch gate violation in %s: forbidden import %q outside module/agent/engine/einoimpl", slashRel, impPath)
			}
		}

		// Gate 2: Bare `go ...` statements are forbidden inside module/ and router/ (must use pkg/async.Go)
		if strings.HasPrefix(slashRel, "module/") || strings.HasPrefix(slashRel, "router/") {
			ast.Inspect(fileAST, func(n ast.Node) bool {
				if goStmt, ok := n.(*ast.GoStmt); ok {
					pos := fset.Position(goStmt.Pos())
					t.Errorf("arch gate violation at %s:%d: bare 'go' statement forbidden; use pkg/async.Go", slashRel, pos.Line)
				}
				return true
			})
		}

		// Gate 3: Every Require("perm") in router/ must be registered in opregistry.Default
		if strings.HasPrefix(slashRel, "router/") {
			ast.Inspect(fileAST, func(n ast.Node) bool {
				call, ok := n.(*ast.CallExpr)
				if !ok || len(call.Args) != 1 {
					return true
				}
				sel, ok := call.Fun.(*ast.SelectorExpr)
				if !ok || sel.Sel.Name != "Require" {
					return true
				}
				lit, ok := call.Args[0].(*ast.BasicLit)
				if !ok || lit.Kind != token.STRING {
					return true
				}
				permCode, _ := strconv.Unquote(lit.Value)
				if !opregistry.Default.Exists(permCode) {
					t.Errorf("arch gate violation in %s: unregistered permission %q in Require()", slashRel, permCode)
				}
				return true
			})
		}

		return nil
	})
	if err != nil {
		t.Fatalf("walk internal/: %v", err)
	}
}
