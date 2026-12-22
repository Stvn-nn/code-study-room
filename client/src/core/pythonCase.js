// Runs one program in an already loaded Python runtime, the way `python main.py` would. The worker
// (pythonRunner.js) and the tests share this file, so the tests exercise real CPython behavior.

const HARNESS = `
import asyncio, builtins, gc, io, linecache, os, shutil, sys, tempfile, time, traceback, types

class Waiting:
    def select(self, timeout=None):
        # In short slices, so the time limit can stop a program between them.
        end = time.monotonic() + (timeout or 0)
        while (left := end - time.monotonic()) > 0:
            time.sleep(min(left, 0.02))
        return []

class ProgramLoop(asyncio.base_events.BaseEventLoop):
    """An event loop that only needs a clock. The runtime's own loop hands work to the browser, so
    asyncio.run would fail and unfinished tasks would run after their case had ended."""
    def __init__(self):
        super().__init__()
        self._selector = Waiting()

    def _process_events(self, events):
        pass

    def _write_to_self(self):
        pass

class ProgramPolicy(asyncio.events._BaseDefaultEventLoopPolicy):
    _loop_factory = ProgramLoop

asyncio.events._set_event_loop_policy(ProgramPolicy())
asyncio.run = asyncio.runners.run

class OutputLimit(BaseException):
    pass

class Printed(io.RawIOBase):
    """One output stream. Both streams of a case draw on the same allowance."""
    def __init__(self, used, limit):
        self.used, self.limit, self.data = used, limit, bytearray()

    def writable(self):
        return True

    def write(self, chunk):
        chunk = bytes(chunk)
        room = self.limit - self.used[0]
        self.used[0] += len(chunk)
        self.data += chunk[:max(room, 0)]
        if len(chunk) > room:
            raise OutputLimit
        return len(chunk)

STREAMS = ('stdin', 'stdout', 'stderr', '__stdin__', '__stdout__', '__stderr__')

def run_case(source, stdin_text, limit, start, stop):
    used = [0]
    raw_out, raw_err = Printed(used, limit), Printed(used, limit)
    out = io.TextIOWrapper(raw_out, encoding='utf-8', errors='strict', newline='\\n', write_through=True)
    err = io.TextIOWrapper(raw_err, encoding='utf-8', errors='backslashreplace', newline='\\n', write_through=True)
    stdin = io.TextIOWrapper(io.BytesIO(stdin_text.encode('utf-8', 'replace')), encoding='utf-8', errors='replace')

    saved_builtins = dict(builtins.__dict__)
    saved_streams = {name: getattr(sys, name) for name in STREAMS}
    saved_argv, saved_path, saved_environ = sys.argv, list(sys.path), dict(os.environ)
    saved_recursion, saved_cwd = sys.getrecursionlimit(), os.getcwd()
    saved_modules = dict(sys.modules)

    folder = tempfile.mkdtemp()
    os.chdir(folder)
    main = types.ModuleType('__main__')
    main.__dict__.update(__file__='main.py', __builtins__=builtins)
    sys.modules['__main__'] = main
    sys.argv = ['main.py']
    sys.path.insert(0, folder)
    linecache.cache['main.py'] = (len(source), None, source.splitlines(True), 'main.py')
    for name, stream in zip(STREAMS, (stdin, out, err) * 2):
        setattr(sys, name, stream)
    asyncio.events._set_event_loop_policy(ProgramPolicy())
    saved_loop = asyncio.events._get_running_loop()
    asyncio.events._set_running_loop(None)

    failure = None
    try:
        try:
            start()
            exec(compile(source, 'main.py', 'exec', dont_inherit=True), main.__dict__)
        finally:
            stop()
            # First, and without calling any builtin by name, in case the program replaced one.
            builtins.__dict__.update(saved_builtins)
    except BaseException as error:
        failure = error

    for name in [*builtins.__dict__]:
        if name not in saved_builtins:
            del builtins.__dict__[name]
    sys.setrecursionlimit(saved_recursion)
    asyncio.events._set_running_loop(saved_loop)

    status = 'ok'
    try:
        # Python flushes what the program left in its streams, including streams it made itself.
        for stream in (sys.stdout, sys.stderr):
            try:
                stream.flush()
            except (AttributeError, ValueError, OSError):
                pass
        if isinstance(failure, SystemExit):
            if failure.code is not None and not isinstance(failure.code, int):
                err.write(f'{failure.code}\\n')
                status = 'error'
            elif failure.code:
                status = 'error'
        elif failure is not None and not isinstance(failure, OutputLimit):
            status = 'error'
            if not isinstance(failure, KeyboardInterrupt):
                # The first frame is this function. The rest is the program, as the command line shows it.
                traceback.print_exception(type(failure), failure, failure.__traceback__.tb_next, file=err)
    except OutputLimit:
        pass

    flooded = used[0] > limit
    recycle = isinstance(failure, MemoryError)
    printed = [raw_out.data.decode('utf-8', 'replace'), raw_err.data.decode('utf-8', 'replace')]

    for name, stream in saved_streams.items():
        setattr(sys, name, stream)
    sys.argv = saved_argv
    sys.path[:] = saved_path
    os.environ.clear()
    os.environ.update(saved_environ)
    main.__dict__.clear()
    for name in [*sys.modules]:
        if name not in saved_modules:
            del sys.modules[name]
    sys.modules.update(saved_modules)
    linecache.cache.pop('main.py', None)
    os.chdir(saved_cwd)
    shutil.rmtree(folder, ignore_errors=True)
    failure = None
    gc.collect()
    return [status, printed[0], printed[1], flooded, recycle]
`;

const SIGINT = 2;
const AGAIN_MS = 100;
// A runtime that has grown past HEAVY_BYTES is replaced, so one program cannot starve the next. A
// program that reaches MEMORY_BYTES is stopped, long before it could trouble the learner's computer.
const HEAVY_BYTES = 256 * 1024 * 1024;
const MEMORY_BYTES = 512 * 1024 * 1024;

export function createPythonCases(pyodide, { now = () => performance.now() } = {}) {
  let armed = false; // only while the program runs, so our own code is never interrupted
  let deadline = 0;
  let late = false;
  let full = false;
  let before = 0; // memory in use when the case began
  let input = new Uint8Array(0);
  let read = 0;
  const heap = () => pyodide._module?.HEAPU8.length ?? 0;

  // Python looks here between instructions. Once the case is out of time or memory it sees SIGINT, and
  // sees it again later if the program swallowed it. In between, Python's own error handling is left alone.
  pyodide.setInterruptBuffer({
    get 0() {
      if (!armed) return 0;
      if (!full && heap() > Math.max(MEMORY_BYTES, before)) {
        full = true;
        deadline = 0;
      }
      if (now() < deadline) return 0;
      if (!full) late = true;
      deadline = now() + AGAIN_MS;
      return SIGINT;
    },
    set 0(value) {}, // Python clears the signal after reading it
  });
  // Anything written outside a case goes nowhere, and never to the browser console.
  pyodide.setStdout({ batched() {} });
  pyodide.setStderr({ batched() {} });
  // For programs that read file descriptor 0 directly, such as open(0).
  pyodide.setStdin({
    isatty: false,
    read(buffer) {
      const chunk = input.subarray(read, read + buffer.length);
      buffer.set(chunk);
      read += chunk.length;
      return chunk.length;
    },
  });
  const namespace = pyodide.globals.get('dict')();
  pyodide.runPython(HARNESS, { globals: namespace });
  const runCase = namespace.get('run_case');
  const stop = () => { armed = false; };

  return {
    run(source, stdin, { caseMs, printedBytes }) {
      input = new TextEncoder().encode(stdin);
      read = 0;
      late = false;
      full = false;
      before = heap();
      const start = () => {
        deadline = now() + caseMs;
        armed = true;
      };
      let result;
      try {
        result = runCase(source, stdin, printedBytes, start, stop);
        let [exit, stdout, stderr, flooded, recycle] = result.toJs();
        if (flooded) exit = 'output_limit';
        else if (full) {
          exit = 'error';
          if (!stderr.includes('MemoryError')) stderr += 'MemoryError\n';
        } else if (late) exit = 'timeout';
        return { exit, stdout, stderr, recycle: recycle || full || heap() > HEAVY_BYTES };
      } catch (error) {
        // The runtime itself failed, most often because recursion used up the stack. It cannot be
        // used again, so the worker is replaced.
        const reason = error instanceof RangeError || /call stack/i.test(String(error?.message))
          ? 'RecursionError: maximum recursion depth exceeded' : 'MemoryError';
        return { exit: 'error', stdout: '', stderr: `${reason}\n`, recycle: true };
      } finally {
        stop();
        try {
          result?.destroy();
        } catch {
          // Nothing to free in a runtime that has failed.
        }
      }
    },
  };
}
