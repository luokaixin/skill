// node --test dist/test 的目录模块入口；各测试文件仍独立编译和执行断言。
import "./auth-config.test.js";
import "./skill-files.test.js";
import "./github.test.js";
import "./mcp.test.js";
import "./stdio.test.js";
import "./http.test.js";
