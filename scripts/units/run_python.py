"""Run authored exercise programs against their cases. Trusted project content only.

Reads {"jobs": [{"id", "source", "input"}]} on stdin and prints {"id": {"output", "error"}}.
This is a content check. It is never imported or started by the server.
"""
import contextlib
import io
import json
import sys

STEP_LIMIT = 1_000_000


class StepLimit(BaseException):
    pass


def run(source, text):
    steps = 0

    def trace(frame, kind, arg):
        nonlocal steps
        steps += 1
        if steps > STEP_LIMIT:
            raise StepLimit()
        return trace

    out = io.StringIO()
    stdin = sys.stdin
    sys.stdin = io.StringIO(text)
    try:
        code = compile(source, 'main.py', 'exec')
        with contextlib.redirect_stdout(out):
            sys.settrace(trace)
            try:
                exec(code, {'__name__': '__main__'})
            finally:
                sys.settrace(None)
        return {'output': out.getvalue(), 'error': None}
    except SystemExit:
        return {'output': out.getvalue(), 'error': None}
    except StepLimit:
        return {'output': out.getvalue(), 'error': 'StepLimit'}
    except BaseException as error:  # noqa: BLE001 - every failure is reported to the builder
        return {'output': out.getvalue(), 'error': f'{type(error).__name__}: {error}'}
    finally:
        sys.stdin = stdin


if __name__ == '__main__':
    jobs = json.loads(sys.stdin.buffer.read().decode('utf8'))['jobs']
    results = {job['id']: run(job['source'], job['input']) for job in jobs}
    sys.stdout.buffer.write(json.dumps(results).encode('utf8'))
