class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.32"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.32/dooc-darwin-arm64.tar.gz"
      sha256 "da677b060a96481bb760d093ede8c216336a66e7fc22df982109e07a3dbe63e7"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.32/dooc-darwin-x64.tar.gz"
      sha256 "1b7b4c804efaf880061f3bb0092b5645176e495145d35390a85921efef04e351"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.32/dooc-linux-arm64.tar.gz"
      sha256 "19cb3f4af50c26a18c8ce5aad1af089041bf88f5dceaa72b2ba862e3a0a3a13a"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.32/dooc-linux-x64.tar.gz"
      sha256 "1d7e80bac7a31538eea9b570d2275cf4e3e400d3057f27b450af0ec78baaec5c"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
