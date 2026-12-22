class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.60"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.60/dooc-darwin-arm64.tar.gz"
      sha256 "35556e1325e8ec5896ac2f5a0721ccfa91ee42bbc4e0d21a4f0b686e6f22629e"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.60/dooc-darwin-x64.tar.gz"
      sha256 "ddecbbefa829e8f05f7ab9670f379c726da4b0db3013763d794c3ba867b9a5d9"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.60/dooc-linux-arm64.tar.gz"
      sha256 "e1e457ab9ec96711119971134eec8fe969b9217619a5d42127fc9b744b37fb42"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.60/dooc-linux-x64.tar.gz"
      sha256 "ad2ef2d4c14760214d9feb06dd1f731d747615744182b4488a10239e9b4150e4"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
