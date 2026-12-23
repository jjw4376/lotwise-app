"""테스트 설정. 기존 테스트가 쓰는 개발용 DB API를 켠다 (실제 서비스에서는 꺼져 있다)."""
import os

os.environ.setdefault("LOTWISE_DB_API", "1")
os.environ.setdefault("LOTWISE_RATE_PER_MIN", "0")  # 테스트는 한 IP로 수백 번 부른다. 한도 자체는 test_ratelimit.py에서 본다
