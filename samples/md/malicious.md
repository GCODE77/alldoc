# 악성 마크다운 시험

<script>document.title='XSS'</script>

<img src=x onerror="document.title='XSS2'">

[자바스크립트 링크](javascript:alert(1)) 와 [데이터 링크](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)

![외부 그림](https://example.invalid/tracker.png)

![상대 그림](./local.png)

![안쪽 그림](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==)

<a href="javascript:alert(2)" onclick="alert(3)">원시 HTML 링크</a>
