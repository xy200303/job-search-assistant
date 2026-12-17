package career

import (
	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"net/http"
	"path/filepath"
	"sync"
)

type Service struct {
	store           *database.Store
	catalog         *catalog.Catalog
	catalogMu       sync.RWMutex
	snapshotRoot    string
	files           filecontract.Service
	analyticsPython string
	coach           agentcontract.ScopedTurnService
	tools           toolcontract.ChatTools
	skillsDir       string
}

func NewService(
	store *database.Store,
	cat *catalog.Catalog,
	files filecontract.Service,
	analyticsPython string,
	coach agentcontract.ScopedTurnService,
	skillsDir string,
) *Service {
	service := &Service{
		store:           store,
		catalog:         cat,
		files:           files,
		analyticsPython: analyticsPython,
		coach:           coach,
		skillsDir:       skillsDir,
	}
	if cat != nil {
		service.snapshotRoot = filepath.Dir(cat.Dir())
		service.loadPublishedSnapshot()
	}
	service.recoverInterruptedImports()
	return service
}

func (s *Service) WithChatTools(tools toolcontract.ChatTools) *Service {
	s.tools = tools
	return s
}

func (s *Service) Catalog() *catalog.Catalog {
	s.catalogMu.RLock()
	defer s.catalogMu.RUnlock()
	return s.catalog
}

func catalogUnavailable() error {
	return errs.New(http.StatusServiceUnavailable, 50330, "err.career.catalog_unavailable", "岗位网络尚未准备好，请稍后再试", nil)
}

func notFound(message string) error {
	return errs.New(http.StatusNotFound, 40430, "err.career.not_found", message, nil)
}

func badRequest(errKey, message string) error {
	return errs.New(http.StatusBadRequest, 40030, errKey, message, nil)
}

func internalError(err error) error {
	return errs.New(http.StatusInternalServerError, 50030, "err.career.internal", "求职数据服务暂时不可用", nil)
}
