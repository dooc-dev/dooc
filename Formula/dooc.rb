class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.58"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.58/dooc-darwin-arm64.tar.gz"
      sha256 "8d37a352fc63c131ba9394d349da6ffd967d268a7674ed2943df45f42fe8fe6f"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.58/dooc-darwin-x64.tar.gz"
      sha256 "1d77b0b6b95b66a55c6b202818a9156924cf46c032df805d35dc94691fca47f6"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.58/dooc-linux-arm64.tar.gz"
      sha256 "34bea8e23a6d2644da9f9fae061f3eb640f2fc92d5b0a574c1d926ed45ff01a5"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.58/dooc-linux-x64.tar.gz"
      sha256 "93808435f945d5a9296f1da69fc14a3a41a0540f56f10d48e69a767321c72b8d"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
